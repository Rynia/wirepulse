import type { AccentColor, ImportResult, ImportWarning } from "./types.js";

interface ParsedMermaidNode {
  id: string;
  label: string;
  sublabel?: string;
  icon: string;
  color: AccentColor;
  group?: string;
  pulse?: boolean;
}

interface ParsedMermaidEdge {
  from: string;
  to: string;
  label?: string;
  flow: "packet" | "dash" | "pulse" | "solid";
  bidir: boolean;
  color?: AccentColor;
}

interface ParsedMermaidGroup {
  id: string;
  label: string;
  color: AccentColor;
}

const GROUP_COLORS: AccentColor[] = ["cyan", "violet", "emerald", "amber", "blue", "rose"];

/**
 * Infer a crisp semantic icon and accent color from a node's label/shape
 * so converted Mermaid diagrams instantly look hand-crafted.
 */
function inferStyleFromLabel(
  label: string,
  shapeHint: "db" | "decision" | "circle" | "default"
): { icon: string; color: AccentColor; pulse?: boolean } {
  const lower = label.toLowerCase();

  if (/\b(redis|cache|memcached|cdn|fastly|cloudflare|edge)\b/.test(lower)) {
    return { icon: "bolt", color: "amber" };
  }
  if (shapeHint === "db" || /\b(postgres|mysql|mongo|sqlite|sql|database|db|supabase|dynamo|vector|pgvector|qdrant|pinecone)\b/.test(lower)) {
    return { icon: "database", color: "emerald" };
  }
  if (/\b(kafka|queue|sqs|rabbitmq|pubsub|event|stream|bus|broker)\b/.test(lower)) {
    return { icon: "queue", color: "rose" };
  }
  if (/\b(auth|oauth|jwt|gateway|firewall|waf|guard|security|shield|proxy|nginx)\b/.test(lower)) {
    return { icon: "shield", color: "violet", pulse: true };
  }
  if (/\b(ai|llm|agent|claude|gpt|gemini|model|openai|anthropic|rag|mcp|embed)\b/.test(lower)) {
    return { icon: "sparkles", color: "violet", pulse: true };
  }
  if (/\b(browser|web|client|frontend|react|next|vue|ui|app|spa)\b/.test(lower)) {
    return { icon: "browser", color: "cyan", pulse: true };
  }
  if (/\b(mobile|ios|android|phone)\b/.test(lower)) {
    return { icon: "mobile", color: "cyan", pulse: true };
  }
  if (/\b(user|customer|dev|developer|admin)\b/.test(lower)) {
    return { icon: "user", color: "cyan", pulse: true };
  }
  if (/\b(cli|terminal|shell|bash|ssh)\b/.test(lower)) {
    return { icon: "terminal", color: "cyan", pulse: true };
  }
  if (/\b(git|github|repo|pr|branch|ci|cd|action|deploy)\b/.test(lower)) {
    return { icon: "git", color: "blue" };
  }
  if (/\b(docker|container|k8s|kubernetes|pod|helm|build)\b/.test(lower)) {
    return { icon: "box", color: "blue" };
  }
  if (/\b(s3|bucket|storage|blob|disk|file|cdn)\b/.test(lower)) {
    return { icon: "storage", color: "amber" };
  }
  if (/\b(worker|lambda|function|cron|job|processor)\b/.test(lower)) {
    return { icon: "lambda", color: "orange" };
  }
  if (/\b(api|service|server|backend|node|go|rust|python|micro)\b/.test(lower)) {
    return { icon: "server", color: "blue" };
  }
  if (/\b(search|elastic|algolia|bm25|index)\b/.test(lower)) {
    return { icon: "search", color: "amber" };
  }
  if (/\b(webhook|stripe|payment|billing|mail|email|notify)\b/.test(lower)) {
    return { icon: "plug", color: "orange" };
  }
  if (/\b(cloud|aws|gcp|azure|internet|web)\b/.test(lower)) {
    return { icon: "cloud", color: "cyan" };
  }
  if (shapeHint === "decision") {
    return { icon: "layers", color: "amber" };
  }
  return { icon: "server", color: "blue" };
}

function sanitizeId(raw: string): string {
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9_-]/g, "_");
  return cleaned || "node";
}

function parseNodeToken(token: string): {
  id: string;
  label?: string;
  sublabel?: string;
  shapeHint: "db" | "decision" | "circle" | "default";
} {
  const trimmed = token.trim();

  // Match shapes: id[(Label)], id([Label]), id((Label)), id{Label}, id[Label], id(Label)
  const patterns: Array<{ re: RegExp; hint: "db" | "decision" | "circle" | "default" }> = [
    { re: /^([a-zA-Z0-9_-]+)\[\((.+?)\)\]$/, hint: "db" },
    { re: /^([a-zA-Z0-9_-]+)\(\[(.+?)\]\)$/, hint: "default" },
    { re: /^([a-zA-Z0-9_-]+)\(\((.+?)\)\)$/, hint: "circle" },
    { re: /^([a-zA-Z0-9_-]+)\{\{(.+?)\}\}$/, hint: "decision" },
    { re: /^([a-zA-Z0-9_-]+)\{(.+?)\}$/, hint: "decision" },
    { re: /^([a-zA-Z0-9_-]+)\[(.+?)\]$/, hint: "default" },
    { re: /^([a-zA-Z0-9_-]+)\((.+?)\)$/, hint: "default" },
  ];

  for (const { re, hint } of patterns) {
    const m = re.exec(trimmed);
    if (m) {
      const id = sanitizeId(m[1]);
      let rawLabel = m[2].trim().replace(/^["']|["']$/g, "");
      // Split `<br/>` or `\n` into label + sublabel
      const parts = rawLabel.split(/<br\s*\/?>|\\n/i).map((p) => p.trim()).filter(Boolean);
      const label = parts[0] || id;
      const sublabel = parts.length > 1 ? parts.slice(1).join(" · ") : undefined;
      return { id, label, sublabel, shapeHint: hint };
    }
  }

  return { id: sanitizeId(trimmed), shapeHint: "default" };
}

function escapeQuote(s: string): string {
  return s.replace(/"/g, '\\"');
}

const ARROW_RE = /<-->|<==>|<-\.->|-->|==>|-\.->|---/;
const EDGE_ARROWS = ["<-->", "<==>", "<-.->", "--->", "-->", "==>", "-.->", "---"] as const;

interface TopLevelEdgeMatch {
  fromRaw: string;
  toRaw: string;
  arrow: string;
  edgeLabel?: string;
}

/** Find the first edge arrow at top level (outside quotes and node label brackets). */
function parseTopLevelEdge(line: string): TopLevelEdgeMatch | null {
  let quote: '"' | "'" | null = null;
  let square = 0;
  let paren = 0;
  let brace = 0;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quote) {
      if (ch === quote && line[i - 1] !== "\\") quote = null;
      continue;
    }
    if ((ch === '"' || ch === "'") && /(^|[\[({|])\s*$/.test(line.slice(0, i))) {
      quote = ch;
      continue;
    }
    if (ch === "[") {
      square++;
      continue;
    }
    if (ch === "]" && square > 0) {
      square--;
      continue;
    }
    if (ch === "(") {
      paren++;
      continue;
    }
    if (ch === ")" && paren > 0) {
      paren--;
      continue;
    }
    if (ch === "{") {
      brace++;
      continue;
    }
    if (ch === "}" && brace > 0) {
      brace--;
      continue;
    }
    if (square > 0 || paren > 0 || brace > 0) continue;

    // Inline label forms (spaced and compact): A -- label --> B, A--label-->B, A-.label.->B, A==label==>B
    if (i > 0) {
      const rest = line.slice(i);
      const mInline = /\s/.test(line[i - 1])
        ? /^(?:--\s+(.+?)\s+-->|-\.\s+(.+?)\s+\.->|==\s+(.+?)\s+==>)\s*(.+)$/.exec(rest)
        : /^(?:--([^\s->][^>]*?)-->|-\.([^\s.].*?)\.->|==([^\s=>][^>]*?)==>)\s*(.+)$/.exec(rest);
      if (mInline) {
        const fromRaw = line.slice(0, i).trim();
        const toRaw = mInline[4].trim();
        if (fromRaw && toRaw) {
          return {
            fromRaw,
            toRaw,
            arrow: mInline[2] ? "-.->" : mInline[3] ? "==>" : "-->",
            edgeLabel: (mInline[1] || mInline[2] || mInline[3] || "").trim().replace(/^["']|["']$/g, ""),
          };
        }
      }
    }

    for (const arrow of EDGE_ARROWS) {
      if (!line.startsWith(arrow, i)) continue;
      const fromRaw = line.slice(0, i).trim();
      const after = line.slice(i + arrow.length).trim();
      if (!fromRaw || !after) continue;
      if (after.startsWith("|")) {
        const close = after.indexOf("|", 1);
        if (close > 1) {
          const toRaw = after.slice(close + 1).trim();
          if (toRaw) {
            return {
              fromRaw,
              toRaw,
              arrow,
              edgeLabel: after.slice(1, close).trim().replace(/^["']|["']$/g, ""),
            };
          }
        }
      }
      return { fromRaw, toRaw: after, arrow };
    }
  }
  return null;
}

/** True when an arrow remains outside node labels, i.e. a chained `A --> B --> C`. */
function hasExtraArrow(token: string): boolean {
  const bare = token.replace(/\[[^\]]*\]|\([^)]*\)|\{[^}]*\}|"[^"]*"|'[^']*'/g, "");
  return ARROW_RE.test(bare);
}

/** True when `parseNodeToken` would fall back to mangling the token into an id. */
function isUnparsedToken(token: string): boolean {
  return !parseNodeToken(token).label && !/^[a-zA-Z0-9_-]+$/.test(token.trim());
}

/**
 * Detect whether a text string looks like a Mermaid flowchart/graph definition.
 */
export function isMermaidSource(source: string): boolean {
  return /^\s*(?:flowchart|graph)\s+(?:LR|RL|TD|TB|BT)\b/im.test(source);
}

/**
 * Convert a Mermaid `flowchart` / `graph` diagram into clean, animated `wirepulse` `.wp` DSL
 * with automatic semantic icon & color inference.
 */
export function convertMermaidToWirepulse(
  mermaidSource: string,
  options: { title?: string } = {}
): string {
  return convertMermaidWithWarnings(mermaidSource, options).source;
}

/**
 * Same conversion as `convertMermaidToWirepulse`, but also reports every input
 * line that was skipped or could not be converted faithfully.
 */
export function convertMermaidWithWarnings(
  mermaidSource: string,
  options: { title?: string } = {}
): ImportResult {
  const warnings: ImportWarning[] = [];
  const lines = mermaidSource.split(/\r?\n/);
  let direction: "LR" | "TB" = "LR";
  const groups: ParsedMermaidGroup[] = [];
  const groupStack: string[] = [];
  const nodes = new Map<string, ParsedMermaidNode>();
  const edges: ParsedMermaidEdge[] = [];

  const ensureNode = (
    rawToken: string,
    activeGroup?: string
  ): ParsedMermaidNode => {
    const parsed = parseNodeToken(rawToken);
    const existing = nodes.get(parsed.id);
    if (existing) {
      if (parsed.label && existing.label === existing.id) {
        existing.label = parsed.label;
        existing.sublabel = parsed.sublabel;
        const style = inferStyleFromLabel(parsed.label, parsed.shapeHint);
        existing.icon = style.icon;
        existing.color = style.color;
        existing.pulse = style.pulse;
      }
      if (activeGroup && !existing.group) {
        existing.group = activeGroup;
      }
      return existing;
    }

    const label = parsed.label || parsed.id;
    const style = inferStyleFromLabel(label, parsed.shapeHint);
    const node: ParsedMermaidNode = {
      id: parsed.id,
      label,
      sublabel: parsed.sublabel,
      icon: style.icon,
      color: style.color,
      pulse: style.pulse,
      group: activeGroup,
    };
    nodes.set(parsed.id, node);
    return node;
  };

  for (const [index, rawLine] of lines.entries()) {
    const warn = (message: string): void => {
      warnings.push({ line: index + 1, message, source: rawLine.trim() });
    };
    if (rawLine.trim().startsWith("%%{")) {
      warn("Mermaid init directive ignored");
    }
    const line = rawLine.replace(/%%.*$/, "").trim().replace(/\s*;+\s*$/, "").trim();
    if (!line) continue;

    // Skip Mermaid styling / classDef directives
    const directive = /^(classDef|class|style|linkStyle|click)\s+/i.exec(line);
    if (directive) {
      warn(`Unsupported \`${directive[1]}\` directive ignored`);
      continue;
    }

    // Header: flowchart LR / graph TD
    const dirMatch = /^(?:flowchart|graph)\s+(LR|RL|TD|TB|BT)\b/i.exec(line);
    if (dirMatch) {
      const dir = dirMatch[1].toUpperCase();
      direction = dir === "TD" || dir === "TB" || dir === "BT" ? "TB" : "LR";
      if (dir === "BT" || dir === "RL") {
        warn(`Direction ${dir} is not supported; using ${direction}`);
      }
      if (line.slice(dirMatch[0].length).replace(/;/g, "").trim()) {
        warn("Statements after the header on the same line ignored");
      }
      continue;
    }

    // Subgraph start
    const subMatch = /^subgraph\s+([^\[\n]+?)(?:\s*\[(.+?)\])?$/i.exec(line);
    if (subMatch) {
      const rawHead = subMatch[1].trim().replace(/^["']|["']$/g, "");
      const bracketLabel = subMatch[2]?.trim().replace(/^["']|["']$/g, "");
      const id = sanitizeId(rawHead.split(/\s+/)[0]);
      const label = bracketLabel || rawHead;
      const color = GROUP_COLORS[groups.length % GROUP_COLORS.length];
      groups.push({ id, label, color });
      groupStack.push(id);
      continue;
    }

    if (/^end$/i.test(line)) {
      groupStack.pop();
      continue;
    }

    const activeGroup = groupStack[groupStack.length - 1];

    // Edge formats:
    // 1) A -->|label| B   or A -.->|label| B  or A ==>|label| B  or A <-->|label| B
    // 2) A -- label --> B or A -. label .-> B or A == label ==> B
    // 3) A --> B          or A -.-> B         or A ==> B         or A <--> B
    const edgeMatch = parseTopLevelEdge(line);
    if (edgeMatch) {
      const { fromRaw, toRaw, arrow, edgeLabel } = edgeMatch;
      // Support chained `A & B --> C` splits
      const fromParts = fromRaw.split(/\s*&\s*/).filter(Boolean);
      const toParts = toRaw.split(/\s*&\s*/).filter(Boolean);

      if (hasExtraArrow(fromRaw) || hasExtraArrow(toRaw)) {
        warn("Chained edges are not supported; write one edge per line");
      } else {
        for (const token of [...fromParts, ...toParts]) {
          if (isUnparsedToken(token)) warn(`Unrecognized node syntax: ${token.trim()}`);
        }
      }

      const bidir = arrow.startsWith("<");
      const flow: ParsedMermaidEdge["flow"] =
        arrow.includes(".") ? "dash" : arrow.includes("=") ? "pulse" : arrow === "---" ? "solid" : "packet";

      for (const fp of fromParts) {
        const src = ensureNode(fp, activeGroup);
        for (const tp of toParts) {
          const dst = ensureNode(tp, activeGroup);
          edges.push({
            from: src.id,
            to: dst.id,
            label: edgeLabel,
            flow,
            bidir,
            color: src.color,
          });
        }
      }
      continue;
    }

    // Standalone node declaration inside or outside subgraph
    if (/^[a-zA-Z0-9_-]+(?:\[|\(|\{)/.test(line) || /^[a-zA-Z0-9_-]+$/.test(line)) {
      if (isUnparsedToken(line)) {
        warn("Unrecognized statement; converted to a placeholder node");
      } else if (/^(?:flowchart|graph)$/i.test(line)) {
        warn("Header without direction converted to a node");
      }
      ensureNode(line, activeGroup);
    } else {
      warn("Unrecognized statement ignored");
    }
  }

  // Serialize to clean `.wp` DSL
  const out: string[] = [
    `title: ${options.title || "Animated Architecture (Imported from Mermaid)"}`,
    `subtitle: Zero-JS animated SVG — auto-adapts to GitHub Light & Dark mode`,
    `theme: auto`,
    `direction: ${direction}`,
    `speed: normal`,
    ``,
  ];

  if (groups.length > 0) {
    for (const g of groups) {
      out.push(`group ${g.id} "${escapeQuote(g.label)}" color=${g.color}`);
    }
    out.push("");
  }

  for (const n of nodes.values()) {
    const parts = [`node ${n.id} "${escapeQuote(n.label)}"`];
    if (n.sublabel) parts.push(`sub="${escapeQuote(n.sublabel)}"`);
    parts.push(`icon=${n.icon}`, `color=${n.color}`);
    if (n.group) parts.push(`group=${n.group}`);
    if (n.pulse) parts.push(`pulse=true`);
    out.push(parts.join(" "));
  }

  if (edges.length > 0) {
    out.push("");
    for (const e of edges) {
      const arrowSym = e.bidir ? "<->" : "->";
      const parts = [`${e.from} ${arrowSym} ${e.to}`];
      if (e.label) parts.push(`"${escapeQuote(e.label)}"`);
      parts.push(`flow=${e.flow}`);
      if (e.color) parts.push(`color=${e.color}`);
      out.push(parts.join(" "));
    }
  }

  return { source: out.join("\n") + "\n", warnings };
}
