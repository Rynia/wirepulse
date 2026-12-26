import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import {
  compileDiagram, extractSourceFromSvg, handleMcpRequest, layoutDiagram, parseDiagram,
  renderSvg, startStudioServer, TEMPLATES, THEME_NAMES, validateSvg,
} from "../src/index.js";
import { buildStudioHtml } from "../src/studio-html.js";
import type { LayoutResult } from "../src/types.js";

const source = `title: API request
mode: sequence
group services "Services" color=violet
node client "Web client" icon=browser color=cyan x=9000 y=9000
node api "An unusually long actor title that wraps across two lines" sub="Orders" icon=server color=violet row=9 group=services
node db "Database" icon=database color=emerald group=services
client -> api "Create order" flow=packet color=cyan packets=2 curve=smooth
api -> db "INSERT order" flow=pulse
db -> api "created <row> & id" flow=dash
api -> api "Validate input" flow=solid
api -> client "201 Created" flow=dash
db -> db "Persist audit trail" flow=packet
client <-> db "Connection check" flow=packet`;

describe("sequence diagrams", () => {
  it("parses opt-in modes, rejects unknown values, and leaves the default alone", () => {
    const { spec, errors } = parseDiagram(source);
    assert.deepEqual(errors, []);
    assert.equal(spec.mode, "sequence");
    assert.equal(parseDiagram("mode: SEQUENCE").spec.mode, "sequence");
    assert.equal(parseDiagram("mode: architecture").spec.mode, "architecture");
    assert.equal(parseDiagram("node actor").spec.mode, undefined);
    assert.match(parseDiagram("title: Demo\nmode: bad").errors[0].message, /Unknown mode/);
    assert.equal(parseDiagram("title: Demo\nmode: bad").errors[0].line, 2);
    assert.match(parseDiagram('{"mode":123}').errors[0].message, /Unknown mode/);
    assert.match(parseDiagram('{"mode":"other"}').errors[0].message, /Unknown mode/);
  });

  it("supports JSON sequence input through the MCP compiler", () => {
    const jsonSource = JSON.stringify({
      mode: "sequence", nodes: [{ id: "client" }, { id: "server" }],
      edges: [{ from: "client", to: "server", label: "request" }, { from: "server", to: "client", label: "response" }],
    });
    const response = handleMcpRequest({
      jsonrpc: "2.0", id: 1, method: "tools/call",
      params: { name: "compile_diagram", arguments: { source: jsonSource } },
    });
    const result = response?.result as { isError?: boolean; content: Array<{ text: string }> };
    assert.ok(!result.isError);
    const svg = result.content[0].text;
    assert.ok(validateSvg(svg).githubSafe);
    assert.equal((svg.match(/class="wp-lifeline"/g) ?? []).length, 2);
    assert.equal((svg.match(/class="wp-edge"/g) ?? []).length, 2);
    assert.equal(extractSourceFromSvg(svg), jsonSource);
  });

  it("places declared actors before implicit endpoints, preserving declaration order", () => {
    const late = `mode: sequence
implicit -> b "first"
b -> a "second"
node a "Actor A"
node b "Actor B"
node c "Actor C"
a -> later "third"`;
    const { spec, errors } = parseDiagram(late);
    assert.deepEqual(errors, []);
    assert.deepEqual(spec.nodes.map(n => n.id), ["a", "b", "c", "implicit", "later"]);
    assert.deepEqual(spec.edges.map(e => e.label), ["first", "second", "third"]);
    const arch = parseDiagram(late.replace("mode: sequence", "mode: architecture"));
    assert.deepEqual(arch.spec.nodes.map(n => n.id), ["implicit", "b", "a", "c", "later"]);
  });

  it("accepts JSON actor and message order including implicit participants", () => {
    const { spec, errors } = parseDiagram(JSON.stringify({
      mode: "sequence", direction: "TB",
      nodes: [{ id: "b" }, { id: "a" }],
      edges: [{ from: "a", to: "b", label: "request" }, { from: "b", to: "c", label: "forward" },
        { from: "b", to: "a", label: "response" }],
    }));
    assert.deepEqual(errors, []);
    assert.equal(spec.mode, "sequence");
    const layout = layoutDiagram(spec);
    assert.deepEqual(layout.nodes.map(n => n.node.id), ["b", "a", "c"]);
    assert.deepEqual(layout.edges.map(e => e.edge.label), ["request", "forward", "response"]);
    assert.ok(layout.edges[0].startX > layout.edges[0].endX);
    assert.ok(layout.edges[2].startX < layout.edges[2].endX);
    assert.equal(layout.edges[0].startY, layout.edges[0].endY);
  });

  it("aligns lifelines, honors message direction, and keeps labels and self loops in bounds", () => {
    const { spec } = parseDiagram(source);
    const layout = layoutDiagram(spec);
    assert.equal(layout.groups.length, 0);
    assert.equal(layout.nodes.length, 3);
    const lifelines = layout.lifelines;
    assert.ok(lifelines);
    assert.equal(lifelines.length, 3);
    assert.deepEqual(layout.edges.map(e => e.edge.id), spec.edges.map(e => e.id));
    const centers = new Map(layout.nodes.map(n => [n.node.id, n.x + n.width / 2]));
    const bottom = Math.max(...layout.nodes.map(n => n.y + n.height));
    for (const [i, node] of layout.nodes.entries()) {
      const line: NonNullable<LayoutResult["lifelines"]>[number] = lifelines[i];
      assert.equal(node.y, layout.nodes[0].y);
      assert.equal(line.actorId, node.node.id);
      assert.equal(line.x, centers.get(node.node.id));
      assert.equal(line.startY, node.y + node.height);
      assert.equal(line.endY, lifelines[0].endY);
      assert.ok(line.endY < layout.height);
      if (i) assert.ok(node.x > layout.nodes[i - 1].x + layout.nodes[i - 1].width);
    }
    let lastY = bottom;
    for (const edge of layout.edges) {
      assert.equal(edge.startX, centers.get(edge.edge.from));
      assert.equal(edge.endX, centers.get(edge.edge.to));
      assert.ok(edge.labelY - 10 > lastY);
      assert.ok(edge.labelY + 10 < edge.startY);
      assert.ok(edge.startY > lastY);
      assert.ok(edge.endY < lifelines[0].endY);
      const half = edge.labelWidth! / 2;
      assert.ok(edge.labelX - half >= 0 && edge.labelX + half <= layout.width);
      if (edge.edge.from === edge.edge.to) {
        const match = /^M (\d+(?:\.\d+)?) (\d+) H (\d+(?:\.\d+)?) V (\d+) H (\d+(?:\.\d+)?)$/.exec(edge.pathD);
        assert.ok(match, edge.pathD);
        const [, x, y, outer, returnY, end] = match.map(Number);
        assert.equal(x, edge.startX);
        assert.equal(y, edge.startY);
        assert.equal(end, edge.endX);
        assert.equal(returnY, edge.endY);
        assert.ok(outer > x && outer < layout.width);
        assert.ok(returnY > y);
        assert.equal(edge.reversePathD, `M ${x} ${returnY} H ${outer} V ${y} H ${x}`);
        const nextActor = layout.nodes.find(n => n.x + n.width / 2 > x);
        if (nextActor) assert.ok(outer < nextActor.x + nextActor.width / 2);
      } else {
        assert.equal(edge.startY, edge.endY);
        assert.equal(edge.pathD, `M ${edge.startX} ${edge.startY} H ${edge.endX}`);
        assert.equal(edge.reversePathD, `M ${edge.endX} ${edge.endY} H ${edge.startX}`);
      }
      lastY = edge.endY;
    }
    assert.ok(layout.edges[0].startX < layout.edges[0].endX);
    assert.ok(layout.edges[2].startX > layout.edges[2].endX);
  });

  it("accommodates long message labels and a self-loop on the rightmost actor", () => {
    const label = "长消息".repeat(18);
    const { spec } = parseDiagram(`mode: sequence\nnode a\nnode b\na -> b "${label}"\nb -> b "${label}"`);
    const layout = layoutDiagram(spec);
    for (const edge of layout.edges) {
      assert.ok(edge.labelWidth! >= label.length * 10);
      assert.ok(edge.labelX - edge.labelWidth! / 2 > 0);
      assert.ok(edge.labelX + edge.labelWidth! / 2 < layout.width);
    }
    assert.ok(layout.edges[0].endX - layout.edges[0].startX > layout.edges[0].labelWidth!);
    const loopX = Number(layout.edges[1].pathD.split(" H ")[1].split(" V ")[0]);
    assert.ok(loopX < layout.width);
    assert.ok(loopX - layout.edges[1].startX > layout.edges[1].labelWidth!);
  });

  it("renders empty, isolated actor, and self-only diagrams as finite CSP-safe SVGs", () => {
    for (const input of ["mode: sequence", "mode: sequence\nnode solo", "mode: sequence\nsolo -> solo"]) {
      const result = compileDiagram(input);
      assert.deepEqual(result.errors, []);
      assert.ok(result.validation.githubSafe);
      assert.doesNotMatch(result.svg, /(?:NaN|Infinity)/);
      assert.match(result.svg, /data-wp-mode="sequence"/);
      assert.match(result.svg, /aria-label="Animated Sequence Diagram"/);
    }
  });

  it("renders escaped labels and themed, motion-safe, self-contained SVGs", () => {
    for (const theme of THEME_NAMES) {
      const result = compileDiagram(source, { theme });
      assert.deepEqual(result.errors, []);
      assert.ok(result.validation.githubSafe, theme);
      assert.equal((result.svg.match(/class="wp-lifeline"/g) ?? []).length, 3);
      assert.equal((result.svg.match(/class="wp-edge"/g) ?? []).length, 7);
      assert.match(result.svg, /created &lt;row&gt; &amp; id/);
      assert.match(result.svg, /marker-start="url\(#wp-arrow-/);
      assert.match(result.svg, /<animateMotion /);
      assert.match(result.svg, /@media \(prefers-reduced-motion: reduce\)\s*\{\s*\.wp-sequence-packets \{ display: none; \}/);
      assert.doesNotMatch(result.svg, /data-wp-step-[xy]=|<script\b|<foreignObject\b/i);
      assert.equal(extractSourceFromSvg(result.svg), source);
    }
    const paused = compileDiagram(source, { paused: true }).svg;
    assert.doesNotMatch(paused, /<animateMotion /);
    assert.match(paused, /animation-play-state: paused/);
    assert.equal((paused.match(/class="wp-lifeline"/g) ?? []).length, 3);
  });

  it("keeps explicit and default architecture layouts byte-identical", () => {
    for (const template of TEMPLATES) {
      const { spec } = parseDiagram(template.source);
      assert.equal(renderSvg(spec), renderSvg({ ...spec, mode: "architecture" }), template.id);
      assert.doesNotMatch(renderSvg(spec), /wp-lifeline|data-wp-mode="sequence"/);
    }
  });

  it("compiles the example through the CLI and validates both light/dark outputs", () => {
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), "wirepulse-sequence-test-"));
    try {
      const cli = path.resolve("dist/cli.js");
      const examplePath = path.resolve("examples/sequence.wp");
      const output = path.join(temp, "sequence.svg");
      const stdout = execFileSync(process.execPath, [cli, "build", examplePath, "-o", output, "--light-dark"], { encoding: "utf8" });
      assert.match(stdout, /alt="Sequence Diagram"/);
      for (const suffix of ["light", "dark"]) {
        const out = path.join(temp, `sequence-${suffix}.svg`);
        const svg = fs.readFileSync(out, "utf8");
        assert.ok(validateSvg(svg).githubSafe);
        assert.match(svg, /data-wp-mode="sequence"/);
        assert.equal((svg.match(/class="wp-lifeline"/g) ?? []).length, 3);
        assert.equal((svg.match(/class="wp-edge"/g) ?? []).length, 5);
        execFileSync(process.execPath, [cli, "validate", out]);
      }
    } finally { fs.rmSync(temp, { recursive: true, force: true }); }
  });

  it("supports the local Studio render endpoint and static Studio controls", async () => {
    const studio = await startStudioServer({ port: 0, version: "test" });
    try {
      const html = await (await fetch(studio.url)).text();
      const token = /"apiToken":"([0-9a-f]+)"/.exec(html)?.[1];
      assert.ok(token);
      const response = await fetch(`${studio.url}/api/render`, {
        method: "POST", headers: { "Content-Type": "application/json", "X-Wirepulse-Token": token },
        body: JSON.stringify({ source, paused: true, previewMode: "light" }),
      });
      assert.equal(response.status, 200);
      const rendered = await response.json() as { svg: string; previewSvg: string; errors: unknown[]; validation: { githubSafe: boolean } };
      assert.deepEqual(rendered.errors, []);
      assert.ok(rendered.validation.githubSafe);
      assert.match(rendered.svg, /data-wp-mode="sequence"/);
      assert.match(rendered.previewSvg, /data-wp-mode="sequence"/);
      assert.doesNotMatch(rendered.previewSvg, /<animateMotion /);
      for (const page of [html, buildStudioHtml({ initialSource: source, canSaveToDisk: false, version: "test", mode: "static" })]) {
        assert.match(page, /Edit actor order in the source/);
        assert.match(page, /if \(sequence\) return;/);
      }
    } finally { await studio.close(); }
  });
});
