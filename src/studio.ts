import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { convertMermaidWithWarnings } from "./mermaid.js";
import { describeMotion } from "./motion/index.js";
import { parseDiagram, updateMotionInSource, updateNodeGridInSource } from "./parser.js";
import { analyzeGitHubRepo } from "./repo-analyzer.js";
import { renderSvg } from "./renderer.js";
import { buildStudioHtml } from "./studio-html.js";
import { TEMPLATES } from "./templates.js";
import type { ThemeName } from "./types.js";
import { validateSvg } from "./validator.js";

export interface StudioServerOptions {
  port: number;
  host?: string;
  filePath?: string;
  outSvgPath?: string;
  version: string;
}

export interface RunningStudio {
  server: http.Server;
  url: string;
  close: () => Promise<void>;
}

function readJsonBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (chunk: Buffer) => {
      raw += chunk.toString("utf8");
      if (raw.length > 2_000_000) {
        reject(new Error("Request payload too large"));
      }
    });
    req.on("end", () => {
      try {
        resolve(raw ? (JSON.parse(raw) as Record<string, unknown>) : {});
      } catch (err) {
        reject(err);
      }
    });
    req.on("error", reject);
  });
}

const TOKEN_HEADER = "x-wirepulse-token";

/** `Host` header values that name this Studio. Anything else may be a DNS-rebinding page. */
function allowedHostHeaders(host: string, port: number): Set<string> {
  const names = ["localhost", "127.0.0.1", "[::1]"];
  if (host !== "0.0.0.0" && host !== "::") {
    names.push(host.includes(":") ? `[${host}]` : host.toLowerCase());
  }
  // Browsers omit the default HTTP port from both Host and Origin.
  return new Set(names.flatMap((n) => (port === 80 ? [n, `${n}:80`] : [`${n}:${port}`])));
}

/** Returns why a POST /api/* request must be refused, or undefined if it came from the Studio page. */
function rejectionReason(req: http.IncomingMessage, token: Buffer): string | undefined {
  const { origin } = req.headers;
  if (origin !== undefined && origin !== `http://${req.headers.host?.toLowerCase()}`) {
    return "Cross-origin request refused.";
  }
  const mediaType = (req.headers["content-type"] ?? "").split(";")[0].trim().toLowerCase();
  if (mediaType !== "application/json") {
    return "Content-Type must be application/json.";
  }
  const given = Buffer.from(String(req.headers[TOKEN_HEADER] ?? ""));
  if (given.length !== token.length || !crypto.timingSafeEqual(given, token)) {
    return "Missing or invalid session token. Reload the Studio page.";
  }
  return undefined;
}

export function startStudioServer(opts: StudioServerOptions): Promise<RunningStudio> {
  const host = opts.host ?? "127.0.0.1";
  const resolvedFile = opts.filePath ? path.resolve(opts.filePath) : undefined;
  const initialSource =
    resolvedFile && fs.existsSync(resolvedFile)
      ? fs.readFileSync(resolvedFile, "utf8")
      : TEMPLATES[0].source;

  const apiToken = crypto.randomBytes(32).toString("hex");
  const tokenBytes = Buffer.from(apiToken);
  const html = buildStudioHtml({
    apiToken,
    initialSource,
    fileName: resolvedFile ? path.basename(resolvedFile) : undefined,
    canSaveToDisk: Boolean(resolvedFile),
    version: opts.version,
  });

  const server = http.createServer(async (req, res) => {
    const { port } = server.address() as AddressInfo;
    if (!allowedHostHeaders(host, port).has(req.headers.host?.toLowerCase() ?? "")) {
      res.writeHead(403, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Unrecognized Host header." }));
      return;
    }

    const reqUrl = new URL(req.url ?? "/", "http://localhost");

    if (req.method === "POST" && reqUrl.pathname.startsWith("/api/")) {
      const reason = rejectionReason(req, tokenBytes);
      if (reason) {
        res.writeHead(403, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: reason }));
        return;
      }
    }

    if (req.method === "GET" && (reqUrl.pathname === "/" || reqUrl.pathname === "/index.html")) {
      // no-store: a cached page would carry the previous session's token.
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
      res.end(html);
      return;
    }

    if (req.method === "GET" && reqUrl.pathname === "/api/health") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true, version: opts.version }));
      return;
    }

    if (req.method === "POST" && reqUrl.pathname === "/api/render") {
      try {
        const body = await readJsonBody(req);
        const source = typeof body.source === "string" ? body.source : "";
        const themeOverride =
          typeof body.theme === "string" && body.theme.length > 0
            ? (body.theme as ThemeName)
            : undefined;
        const speedMultiplier =
          typeof body.speedMultiplier === "number" ? body.speedMultiplier : 1;
        const paused = Boolean(body.paused);
        const previewMode = body.previewMode === "light" ? "light" : "dark";

        const { spec, errors } = parseDiagram(source);
        const effectiveTheme = themeOverride ?? spec.theme;

        // Pure export SVG (preserves `auto` media query!)
        const svg = renderSvg(spec, {
          theme: effectiveTheme,
          speedMultiplier,
          paused,
        });

        // For the interactive GitHub Light/Dark preview toggle, force light/dark when theme === 'auto'
        const previewSvg =
          effectiveTheme === "auto"
            ? renderSvg(spec, {
                theme: previewMode === "light" ? "paper" : "midnight",
                speedMultiplier,
                paused,
              })
            : svg;

        const validation = validateSvg(svg);

        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            svg,
            previewSvg,
            errors,
            validation,
            nodeCount: spec.nodes.length,
            edgeCount: spec.edges.length,
            motion: describeMotion(spec, speedMultiplier),
          })
        );
      } catch (err) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            error: err instanceof Error ? err.message : String(err),
          })
        );
      }
      return;
    }

    if (req.method === "POST" && reqUrl.pathname === "/api/move-node") {
      try {
        const body = await readJsonBody(req);
        const source = typeof body.source === "string" ? body.source : "";
        const nodeId = typeof body.nodeId === "string" ? body.nodeId : "";
        const col = typeof body.col === "number" ? Math.max(0, Math.round(body.col)) : 0;
        const row = typeof body.row === "number" ? Math.max(0, Math.round(body.row)) : 0;

        const updatedSource = updateNodeGridInSource(source, nodeId, col, row);
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ source: updatedSource }));
      } catch (err) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({ error: err instanceof Error ? err.message : String(err) })
        );
      }
      return;
    }

    if (req.method === "POST" && reqUrl.pathname === "/api/set-motion") {
      try {
        const body = await readJsonBody(req);
        const source = typeof body.source === "string" ? body.source : "";
        const { key, value } = body;
        const valid =
          (key === "motion" || key === "flow" || key === "speed") &&
          (value === null || (typeof value === "string" && /^[a-z]+$/.test(value)));
        if (!valid) throw new Error("Expected key motion, flow or speed and a word or null as value.");
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ source: updateMotionInSource(source, key, value) }));
      } catch (err) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({ error: err instanceof Error ? err.message : String(err) })
        );
      }
      return;
    }

    if (req.method === "POST" && reqUrl.pathname === "/api/import-mermaid") {
      try {
        const body = await readJsonBody(req);
        const mermaid = typeof body.mermaid === "string" ? body.mermaid : "";
        const converted = convertMermaidWithWarnings(mermaid);
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(converted));
      } catch (err) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({ error: err instanceof Error ? err.message : String(err) })
        );
      }
      return;
    }

    if (req.method === "POST" && reqUrl.pathname === "/api/analyze-repo") {
      try {
        const body = await readJsonBody(req);
        const repo = typeof body.repo === "string" ? body.repo : "";
        const result = await analyzeGitHubRepo(repo);
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(result));
      } catch (err) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({ error: err instanceof Error ? err.message : String(err) })
        );
      }
      return;
    }

    if (req.method === "POST" && reqUrl.pathname === "/api/save") {
      if (!resolvedFile) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "No file attached to studio session." }));
        return;
      }
      try {
        const body = await readJsonBody(req);
        if (typeof body.source === "string") {
          fs.writeFileSync(resolvedFile, body.source, "utf8");
        }
        if (opts.outSvgPath && typeof body.svg === "string") {
          fs.writeFileSync(path.resolve(opts.outSvgPath), body.svg, "utf8");
        }
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true }));
      } catch (err) {
        res.writeHead(500, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({ error: err instanceof Error ? err.message : String(err) })
        );
      }
      return;
    }

    res.writeHead(404, { "Content-Type": "text/plain" });
    res.end("Not Found");
  });

  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(opts.port, host, () => {
      const addr = server.address();
      const actualPort =
        addr && typeof addr === "object" ? addr.port : opts.port;
      resolve({
        server,
        url: `http://${host.includes(":") ? `[${host}]` : host}:${actualPort}`,
        close: () =>
          new Promise<void>((resClose) => {
            server.close(() => resClose());
          }),
      });
    });
  });
}
