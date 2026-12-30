const GROUP_COLORS = ["cyan", "violet", "emerald", "amber", "blue", "rose"];
/**
 * Infer a crisp semantic icon and accent color from a node's label/shape
 * so converted Mermaid diagrams instantly look hand-crafted.
 */
function inferStyleFromLabel(label, shapeHint) {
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
function sanitizeId(raw) {
    const cleaned = raw.trim().replace(/[^a-zA-Z0-9_-]/g, "_");
    return cleaned || "node";
}
function parseNodeToken(token) {
    const trimmed = token.trim();
    // Match shapes: id[(Label)], id([Label]), id(((Label))), id((Label)), id[[Label]], id{{Label}}, id{Label}, id[Label], id(Label)
    const patterns = [
        { re: /^([a-zA-Z0-9_-]+)\[\((.+?)\)\]$/, hint: "db" },
        { re: /^([a-zA-Z0-9_-]+)\(\[(.+?)\]\)$/, hint: "default" },
        { re: /^([a-zA-Z0-9_-]+)\(\(\((.+?)\)\)\)$/, hint: "circle" },
        { re: /^([a-zA-Z0-9_-]+)\(\((.+?)\)\)$/, hint: "circle" },
        { re: /^([a-zA-Z0-9_-]+)\[\[(.+?)\]\]$/, hint: "default" },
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
function escapeQuote(s) {
    return s.replace(/"/g, '\\"');
}
/** True when `parseNodeToken` would fall back to mangling the token into an id. */
function isUnparsedToken(token) {
    return !parseNodeToken(token).label && !/^[a-zA-Z0-9_-]+$/.test(token.trim());
}
/**
 * Replace content inside `"..."`, `'...'`, `[...]`, `(...)`, and `{...}` with spaces
 * of identical length so edge regexes never match arrows inside node labels/quotes
 * while match lengths still slice the original `line` cleanly.
 */
function maskNodeLabels(line) {
    const chars = line.split("");
    let quote = null;
    let depthSquare = 0;
    let depthParen = 0;
    let depthBrace = 0;
    for (let i = 0; i < chars.length; i++) {
        const ch = chars[i];
        if (quote) {
            chars[i] = "_";
            if (ch === quote && chars[i - 1] !== "\\")
                quote = null;
            continue;
        }
        // Look at `line`, because the bracket is already masked in `chars`.
        if (ch === '"' && i > 0 && "[({".includes(line[i - 1])) {
            quote = ch;
            chars[i] = "_";
            continue;
        }
        if (ch === '"' && depthSquare === 0 && depthParen === 0 && depthBrace === 0) {
            quote = ch;
            chars[i] = "_";
            continue;
        }
        if (ch === "[")
            depthSquare++;
        else if (ch === "]" && depthSquare > 0) {
            depthSquare--;
            chars[i] = "_";
            continue;
        }
        else if (ch === "(")
            depthParen++;
        else if (ch === ")" && depthParen > 0) {
            depthParen--;
            chars[i] = "_";
            continue;
        }
        else if (ch === "{")
            depthBrace++;
        else if (ch === "}" && depthBrace > 0) {
            depthBrace--;
            chars[i] = "_";
            continue;
        }
        if (depthSquare > 0 || depthParen > 0 || depthBrace > 0) {
            chars[i] = "_";
        }
    }
    return chars.join("");
}
// Link formats:
// 1) A -->|label| B   or A -.->|label| B  or A ==>|label| B  or A <-->|label| B
// 2) A -- label --> B or A -. label .-> B or A == label ==> B
// 3) A --> B          or A -.-> B         or A ==> B         or A <--> B
const LINK_RE = /\s*(?:(<-->|<==>|<-\.->|(?<!-)--->(?!>)|(?<!-)-->(?!>)|(?<!=)==>(?!>)|-\.->|(?<!-)---(?!-))(?:\s*\|([^|]+)\|)?|--(?!>)\s*([^\s-](?:.*?[^\s-])??)\s*-->(?!>)|-\.\s*([^\s.](?:.*?[^\s.])??)\s*\.->|==(?!>)\s*([^\s=](?:.*?[^\s=])??)\s*==>(?!>))\s*/dg;
/**
 * Split an edge statement such as `A & B -->|x| C -.-> D` into its node groups
 * and the links between them. `masked` is the line from `maskNodeLabels`.
 */
function parseEdgeChain(line, masked) {
    const groups = [];
    const links = [];
    const pushGroup = (start, end) => {
        const group = [];
        let from = start;
        for (const part of masked.slice(start, end).split("&")) {
            group.push(line.slice(from, from + part.length).trim());
            from += part.length + 1;
        }
        groups.push(group.filter(Boolean));
    };
    let nodeStart = 0;
    for (const m of masked.matchAll(LINK_RE)) {
        pushGroup(nodeStart, m.index);
        nodeStart = m.index + m[0].length;
        const span = m.indices?.slice(2).find(Boolean);
        links.push({
            arrow: m[1] ?? (m[4] ? "-.->" : m[5] ? "==>" : "-->"),
            label: span && line.slice(span[0], span[1]).trim().replace(/^["']|["']$/g, ""),
        });
    }
    pushGroup(nodeStart, line.length);
    return { groups, links };
}
/**
 * Detect whether a text string looks like a Mermaid flowchart/graph definition.
 */
export function isMermaidSource(source) {
    return /^\s*(?:flowchart|graph)\s+(?:LR|RL|TD|TB|BT)\b/im.test(source);
}
/**
 * Convert a Mermaid `flowchart` / `graph` diagram into clean, animated `wirepulse` `.wp` DSL
 * with automatic semantic icon & color inference.
 */
export function convertMermaidToWirepulse(mermaidSource, options = {}) {
    return convertMermaidWithWarnings(mermaidSource, options).source;
}
/**
 * Same conversion as `convertMermaidToWirepulse`, but also reports every input
 * line that was skipped or could not be converted faithfully.
 */
export function convertMermaidWithWarnings(mermaidSource, options = {}) {
    const warnings = [];
    const lines = mermaidSource.split(/\r?\n/);
    let direction = "LR";
    const groups = [];
    const groupStack = [];
    const nodes = new Map();
    const edges = [];
    const ensureNode = (rawToken, activeGroup) => {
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
        const node = {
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
        const warn = (message) => {
            warnings.push({ line: index + 1, message, source: rawLine.trim() });
        };
        if (rawLine.trim().startsWith("%%{")) {
            warn("Mermaid init directive ignored");
        }
        const line = rawLine.replace(/%%.*$/, "").trim().replace(/;+$/, "").trim();
        if (!line)
            continue;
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
        const masked = maskNodeLabels(line);
        if (/-{4,}|={3,}/.test(masked)) {
            warn("Unrecognized statement ignored");
            continue;
        }
        const { groups: nodeGroups, links } = parseEdgeChain(line, masked);
        if (links.length > 0 && nodeGroups.every((group) => group.length > 0)) {
            for (const token of nodeGroups.flat()) {
                if (isUnparsedToken(token))
                    warn(`Unrecognized node syntax: ${token}`);
            }
            links.forEach(({ arrow, label }, i) => {
                const bidir = arrow.startsWith("<");
                const flow = arrow.includes(".") ? "dash" : arrow.includes("=") ? "pulse" : arrow === "---" ? "solid" : "packet";
                for (const fp of nodeGroups[i]) {
                    const src = ensureNode(fp, activeGroup);
                    for (const tp of nodeGroups[i + 1]) {
                        const dst = ensureNode(tp, activeGroup);
                        edges.push({
                            from: src.id,
                            to: dst.id,
                            label,
                            flow,
                            bidir,
                            color: src.color,
                        });
                    }
                }
            });
            continue;
        }
        if (/-{3,}|={2,}|-->|==>|-.->/.test(masked)) {
            warn("Unrecognized statement ignored");
            continue;
        }
        // Standalone node declaration inside or outside subgraph
        if (/^[a-zA-Z0-9_-]+(?:\[|\(|\{)/.test(line) || /^[a-zA-Z0-9_-]+$/.test(line)) {
            if (isUnparsedToken(line)) {
                warn("Unrecognized statement; converted to a placeholder node");
            }
            else if (/^(?:flowchart|graph)$/i.test(line)) {
                warn("Header without direction converted to a node");
            }
            ensureNode(line, activeGroup);
        }
        else {
            warn("Unrecognized statement ignored");
        }
    }
    // Serialize to clean `.wp` DSL
    const out = [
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
        if (n.sublabel)
            parts.push(`sub="${escapeQuote(n.sublabel)}"`);
        parts.push(`icon=${n.icon}`, `color=${n.color}`);
        if (n.group)
            parts.push(`group=${n.group}`);
        if (n.pulse)
            parts.push(`pulse=true`);
        out.push(parts.join(" "));
    }
    if (edges.length > 0) {
        out.push("");
        for (const e of edges) {
            const arrowSym = e.bidir ? "<->" : "->";
            const parts = [`${e.from} ${arrowSym} ${e.to}`];
            if (e.label)
                parts.push(`"${escapeQuote(e.label)}"`);
            parts.push(`flow=${e.flow}`);
            if (e.color)
                parts.push(`color=${e.color}`);
            out.push(parts.join(" "));
        }
    }
    return { source: out.join("\n") + "\n", warnings };
}
