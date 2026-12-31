import { ACCENT_NAMES, THEME_NAMES } from "./themes.js";
const VALID_ACCENTS = new Set(ACCENT_NAMES);
const VALID_THEMES = new Set(THEME_NAMES);
const VALID_FLOWS = new Set(["packet", "dash", "pulse", "comet", "solid"]);
const VALID_SPEEDS = new Set(["slow", "normal", "fast"]);
const VALID_CURVES = new Set(["smooth", "ortho", "straight"]);
function parseAccent(val, fallback = "cyan") {
    if (!val)
        return fallback;
    const lower = val.toLowerCase();
    return VALID_ACCENTS.has(lower) ? lower : fallback;
}
function parseLayoutMode(val) {
    if (typeof val !== "string")
        return undefined;
    const lower = val.toLowerCase();
    return lower === "architecture" || lower === "sequence" ? lower : undefined;
}
function parseTheme(val) {
    if (!val)
        return "auto";
    const lower = val.toLowerCase();
    return VALID_THEMES.has(lower) ? lower : "auto";
}
function parseFlow(val) {
    if (typeof val !== "string")
        return undefined;
    const lower = val.toLowerCase();
    return VALID_FLOWS.has(lower) ? lower : undefined;
}
function parseMotion(val) {
    if (typeof val !== "string")
        return undefined;
    const lower = val.toLowerCase();
    return lower === "parallel" || lower === "cascade" ? lower : undefined;
}
const UNKNOWN_MOTION = "Unknown motion. Use parallel or cascade.";
const UNKNOWN_FLOW = "Unknown flow. Use packet, pulse, comet, dash, or solid.";
/**
 * Settles every edge's flow once the whole source has been read, since a global `flow:`
 * may follow the edges it applies to. An edge's own flow always wins.
 */
function resolveFlows(spec, ownFlows) {
    for (const edge of spec.edges) {
        edge.flow = ownFlows.get(edge) ?? spec.flow ?? "packet";
    }
}
function parseSpeed(val) {
    if (!val)
        return undefined;
    const lower = val.toLowerCase();
    return VALID_SPEEDS.has(lower) ? lower : undefined;
}
function parseCurve(val) {
    if (!val)
        return undefined;
    const lower = val.toLowerCase();
    return VALID_CURVES.has(lower) ? lower : undefined;
}
function parseBool(val) {
    if (!val)
        return false;
    const lower = val.toLowerCase();
    return lower === "true" || lower === "1" || lower === "yes";
}
/** `motion` and `flow` came later, so a node called "flow:" in an existing edge is still an edge. */
const HEADER_RE = /^(title|subtitle|theme|mode|direction|speed|(?:motion|flow)(?!\s*:\s*<?--?>))\s*:\s*(.+)$/i;
/**
 * Scan a DSL line, keeping decoded tokens and their original source spans.
 */
function scanLineTokens(line) {
    const tokens = [];
    let current = "";
    let start = -1;
    let quote = null;
    let fullyQuoted = false;
    const finishToken = (end) => {
        if (start === -1)
            return;
        tokens.push({ value: current, start, end, fullyQuoted: fullyQuoted && quote === null });
        current = "";
        start = -1;
    };
    for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (quote) {
            if (ch === "\\" && i + 1 < line.length) {
                current += line[i + 1];
                i++;
            }
            else if (ch === quote) {
                quote = null;
            }
            else {
                current += ch;
            }
            continue;
        }
        if (ch === "#") {
            finishToken(i);
            break;
        }
        if (/\s/.test(ch)) {
            finishToken(i);
            continue;
        }
        if (start === -1)
            start = i;
        if (ch === '"' || ch === "'") {
            fullyQuoted = i === start;
            quote = ch;
            continue;
        }
        fullyQuoted = false;
        current += ch;
    }
    finishToken(line.length);
    return { tokens, closed: quote === null };
}
function attributeKey(token) {
    return /^([a-zA-Z_][a-zA-Z0-9_-]*)=/.exec(token)?.[1].toLowerCase();
}
function splitKeyValues(tokens, positionalSlots) {
    const positionals = [];
    const attrs = {};
    const keys = new Map();
    // Reserve the label slot in either order. A fully quoted "label=..." can itself be text.
    const hasLabel = tokens.some((tok) => !tok.fullyQuoted && attributeKey(tok.value) === "label");
    const slots = hasLabel ? positionalSlots - 1 : positionalSlots;
    for (const tok of tokens) {
        const key = tok.fullyQuoted && positionals.length < slots ? undefined : attributeKey(tok.value);
        if (key !== undefined) {
            keys.set(tok, key);
            attrs[key] = tok.value.slice(key.length + 1);
        }
        else {
            positionals.push(tok.value);
        }
    }
    return { positionals, attrs, keys };
}
function isJsonRecord(value) {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}
function jsonCollection(obj, key, errors) {
    const value = obj[key];
    if (value === undefined)
        return [];
    if (!Array.isArray(value)) {
        errors.push({ line: 1, message: `${key} must be an array.` });
        return [];
    }
    return value;
}
function storeNode(spec, nodes, node) {
    const existing = nodes.get(node.id);
    if (existing) {
        Object.assign(existing, node);
    }
    else {
        spec.nodes.push(node);
        nodes.set(node.id, node);
    }
}
function ensureEdgeNodes(spec, nodes, from, to) {
    for (const id of [from, to]) {
        if (!nodes.has(id)) {
            storeNode(spec, nodes, { id, label: id, icon: "box", color: "slate" });
        }
    }
}
function parseJsonDiagram(raw) {
    const errors = [];
    const spec = {
        theme: "auto",
        direction: "LR",
        speed: "normal",
        groups: [],
        nodes: [],
        edges: [],
    };
    try {
        const obj = JSON.parse(raw);
        if (typeof obj.title === "string")
            spec.title = obj.title;
        if (typeof obj.subtitle === "string")
            spec.subtitle = obj.subtitle;
        if (typeof obj.theme === "string")
            spec.theme = parseTheme(obj.theme);
        if (obj.mode !== undefined) {
            const mode = parseLayoutMode(obj.mode);
            if (mode)
                spec.mode = mode;
            else
                errors.push({ line: 1, message: "Unknown mode. Use architecture or sequence." });
        }
        if (obj.direction === "TB" || obj.direction === "LR") {
            spec.direction = obj.direction;
        }
        if (typeof obj.speed === "string") {
            spec.speed = parseSpeed(obj.speed) ?? "normal";
        }
        if (obj.motion !== undefined) {
            const motion = parseMotion(obj.motion);
            if (motion)
                spec.motion = motion;
            else
                errors.push({ line: 1, message: UNKNOWN_MOTION });
        }
        if (obj.flow !== undefined) {
            const flow = parseFlow(obj.flow);
            if (flow)
                spec.flow = flow;
            else
                errors.push({ line: 1, message: UNKNOWN_FLOW });
        }
        const ownFlows = new Map();
        const nodes = new Map();
        for (const [index, g] of jsonCollection(obj, "groups", errors).entries()) {
            if (!isJsonRecord(g) || typeof g.id !== "string" || !g.id.trim()) {
                errors.push({ line: 1, message: `groups[${index}] must be an object with a non-empty id.` });
                continue;
            }
            spec.groups.push({
                id: g.id,
                label: typeof g.label === "string" ? g.label : g.id,
                color: parseAccent(typeof g.color === "string" ? g.color : undefined, "slate"),
            });
        }
        for (const [index, n] of jsonCollection(obj, "nodes", errors).entries()) {
            if (!isJsonRecord(n) || typeof n.id !== "string" || !n.id.trim()) {
                errors.push({ line: 1, message: `nodes[${index}] must be an object with a non-empty id.` });
                continue;
            }
            storeNode(spec, nodes, {
                id: n.id,
                label: typeof n.label === "string" ? n.label : n.id,
                sublabel: typeof n.sublabel === "string" ? n.sublabel : typeof n.sub === "string" ? n.sub : undefined,
                icon: typeof n.icon === "string" ? n.icon : "box",
                color: parseAccent(typeof n.color === "string" ? n.color : undefined, "cyan"),
                badge: typeof n.badge === "string" ? n.badge : undefined,
                group: typeof n.group === "string" ? n.group : undefined,
                pulse: Boolean(n.pulse),
                col: typeof n.col === "number" ? n.col : undefined,
                row: typeof n.row === "number" ? n.row : undefined,
                x: typeof n.x === "number" ? n.x : undefined,
                y: typeof n.y === "number" ? n.y : undefined,
            });
        }
        let idx = 0;
        for (const [index, e] of jsonCollection(obj, "edges", errors).entries()) {
            if (!isJsonRecord(e) || typeof e.from !== "string" || !e.from.trim() ||
                typeof e.to !== "string" || !e.to.trim()) {
                errors.push({ line: 1, message: `edges[${index}] must be an object with non-empty from and to.` });
                continue;
            }
            const flow = parseFlow(e.flow);
            const edge = {
                id: typeof e.id === "string" ? e.id : `edge-${idx++}`,
                from: e.from,
                to: e.to,
                label: typeof e.label === "string" ? e.label : undefined,
                flow: flow ?? "packet",
                speed: parseSpeed(typeof e.speed === "string" ? e.speed : undefined),
                color: typeof e.color === "string" ? parseAccent(e.color) : undefined,
                bidir: Boolean(e.bidir),
                packets: typeof e.packets === "number" ? Math.max(1, Math.min(4, Math.round(e.packets))) : undefined,
                curve: parseCurve(typeof e.curve === "string" ? e.curve : undefined),
            };
            spec.edges.push(edge);
            if (flow)
                ownFlows.set(edge, flow);
            ensureEdgeNodes(spec, nodes, e.from, e.to);
        }
        resolveFlows(spec, ownFlows);
    }
    catch (err) {
        errors.push({
            line: 1,
            message: `Invalid JSON: ${err instanceof Error ? err.message : String(err)}`,
        });
    }
    return { spec, errors };
}
/**
 * Parse a wirepulse `.wp` DSL string (or JSON string) into a typed DiagramSpec.
 */
export function parseDiagram(source) {
    const trimmedAll = source.trim();
    if (trimmedAll.startsWith("{")) {
        return parseJsonDiagram(trimmedAll);
    }
    const spec = {
        theme: "auto",
        direction: "LR",
        speed: "normal",
        groups: [],
        nodes: [],
        edges: [],
    };
    const errors = [];
    const nodeMap = new Map();
    const declaredActors = new Set();
    const groupMap = new Map();
    const ownFlows = new Map();
    const lines = source.split(/\r?\n/);
    let edgeIdx = 0;
    for (let i = 0; i < lines.length; i++) {
        const lineNum = i + 1;
        const rawLine = lines[i].trim();
        if (!rawLine || rawLine.startsWith("#") || rawLine.startsWith("//"))
            continue;
        // Key: value header directives (title:, subtitle:, theme:, mode:, direction:, speed:, motion:, flow:)
        const headerMatch = HEADER_RE.exec(rawLine);
        if (headerMatch) {
            const key = headerMatch[1].toLowerCase();
            const rawVal = headerMatch[2].trim();
            const val = (rawVal.startsWith('"') && rawVal.endsWith('"')) ||
                (rawVal.startsWith("'") && rawVal.endsWith("'"))
                ? rawVal.slice(1, -1)
                : rawVal;
            if (key === "title")
                spec.title = val;
            else if (key === "subtitle")
                spec.subtitle = val;
            else if (key === "theme") {
                if (!VALID_THEMES.has(val.toLowerCase())) {
                    errors.push({ line: lineNum, message: `Unknown theme "${val}". Valid: ${THEME_NAMES.join(", ")}` });
                }
                spec.theme = parseTheme(val);
            }
            else if (key === "mode") {
                const mode = parseLayoutMode(val);
                if (mode)
                    spec.mode = mode;
                else
                    errors.push({ line: lineNum, message: "Unknown mode. Use architecture or sequence." });
            }
            else if (key === "direction") {
                const up = val.toUpperCase();
                if (up !== "LR" && up !== "TB") {
                    errors.push({ line: lineNum, message: `Unknown direction "${val}". Use LR or TB.` });
                }
                else {
                    spec.direction = up;
                }
            }
            else if (key === "speed") {
                const spd = parseSpeed(val);
                if (!spd) {
                    errors.push({ line: lineNum, message: `Unknown speed "${val}". Use slow, normal, or fast.` });
                }
                else {
                    spec.speed = spd;
                }
            }
            else if (key === "motion") {
                const motion = parseMotion(val);
                if (motion)
                    spec.motion = motion;
                else
                    errors.push({ line: lineNum, message: UNKNOWN_MOTION });
            }
            else if (key === "flow") {
                const flow = parseFlow(val);
                if (flow)
                    spec.flow = flow;
                else
                    errors.push({ line: lineNum, message: UNKNOWN_FLOW });
            }
            continue;
        }
        const tokens = scanLineTokens(rawLine).tokens.filter((token) => token.value !== "");
        if (tokens.length === 0)
            continue;
        const head = tokens[0].value.toLowerCase();
        // Group declaration: group <id> ["Label"] [color=cyan]
        if (head === "group") {
            const { positionals, attrs } = splitKeyValues(tokens.slice(1), 2);
            const id = positionals[0];
            if (!id) {
                errors.push({ line: lineNum, message: "Group declaration requires an id: group <id> \"Label\"" });
                continue;
            }
            const label = positionals[1] || attrs.label || id;
            const group = {
                id,
                label,
                color: parseAccent(attrs.color, "slate"),
            };
            if (!groupMap.has(id)) {
                spec.groups.push(group);
                groupMap.set(id, group);
            }
            continue;
        }
        // Node declaration: node <id> ["Label"] [sub="..."] [icon=...] [color=...] [badge="..."] [group=...] [pulse=true] [col=0] [row=1] [at=0,1]
        if (head === "node") {
            const { positionals, attrs } = splitKeyValues(tokens.slice(1), 2);
            const id = positionals[0];
            if (!id) {
                errors.push({ line: lineNum, message: "Node declaration requires an id: node <id> \"Label\"" });
                continue;
            }
            const label = positionals[1] || attrs.label || id;
            let col = attrs.col !== undefined ? Number(attrs.col) : undefined;
            let row = attrs.row !== undefined ? Number(attrs.row) : undefined;
            if (attrs.at && attrs.at.includes(",")) {
                const [cStr, rStr] = attrs.at.split(",");
                col = Number(cStr);
                row = Number(rStr);
            }
            const x = attrs.x !== undefined ? Number(attrs.x) : undefined;
            const y = attrs.y !== undefined ? Number(attrs.y) : undefined;
            if (col !== undefined && Number.isNaN(col)) {
                errors.push({ line: lineNum, message: `Invalid col value for node "${id}".` });
                col = undefined;
            }
            if (row !== undefined && Number.isNaN(row)) {
                errors.push({ line: lineNum, message: `Invalid row value for node "${id}".` });
                row = undefined;
            }
            const node = {
                id,
                label,
                sublabel: attrs.sub || attrs.sublabel,
                icon: attrs.icon || "box",
                color: parseAccent(attrs.color, "cyan"),
                badge: attrs.badge,
                group: attrs.group,
                pulse: parseBool(attrs.pulse),
                col,
                row,
                x: x !== undefined && !Number.isNaN(x) ? x : undefined,
                y: y !== undefined && !Number.isNaN(y) ? y : undefined,
            };
            storeNode(spec, nodeMap, node);
            declaredActors.add(id);
            continue;
        }
        // Edge declaration: <from> -> <to> ["label"] [flow=packet] [speed=fast] [bidir=true] [color=...] [packets=2] [curve=smooth]
        // Also supports: <from> <-> <to> (auto bidir=true) and `edge <from> -> <to>`
        const edgeTokens = head === "edge" ? tokens.slice(1) : tokens;
        const arrowIdx = edgeTokens.findIndex(({ value: t }) => t === "->" || t === "<->" || t === "-->" || t === "<-->");
        if (arrowIdx === 1 && edgeTokens.length >= 3) {
            const from = edgeTokens[0].value;
            const arrow = edgeTokens[1].value;
            const to = edgeTokens[2].value;
            const { positionals, attrs } = splitKeyValues(edgeTokens.slice(3), 1);
            const label = positionals[0] || attrs.label;
            const bidir = arrow.startsWith("<") || parseBool(attrs.bidir);
            const packetsNum = attrs.packets !== undefined ? Number(attrs.packets) : undefined;
            const flow = parseFlow(attrs.flow);
            const edge = {
                id: `edge-${edgeIdx++}`,
                from,
                to,
                label,
                flow: flow ?? "packet",
                speed: parseSpeed(attrs.speed),
                color: attrs.color ? parseAccent(attrs.color) : undefined,
                bidir,
                packets: packetsNum !== undefined && !Number.isNaN(packetsNum)
                    ? Math.max(1, Math.min(4, Math.round(packetsNum)))
                    : undefined,
                curve: parseCurve(attrs.curve),
            };
            spec.edges.push(edge);
            if (flow)
                ownFlows.set(edge, flow);
            ensureEdgeNodes(spec, nodeMap, from, to);
            continue;
        }
        errors.push({
            line: lineNum,
            message: `Unrecognized statement: "${rawLine.slice(0, 48)}"`,
        });
    }
    resolveFlows(spec, ownFlows);
    // Explicit actor declarations determine lifeline order; implicit endpoints
    // follow in their original first-seen order. Keep architecture order intact.
    if (spec.mode === "sequence") {
        spec.nodes = [
            ...[...declaredActors].map((id) => nodeMap.get(id)),
            ...spec.nodes.filter((node) => !declaredActors.has(node.id)),
        ];
    }
    return { spec, errors };
}
/**
 * Update (or insert) `col=X row=Y` on a `node <id>` line in `.wp` source text.
 * Used by the Visual Studio when the user drags nodes onto a new grid cell.
 */
export function updateNodeGridInSource(source, nodeId, col, row) {
    // Keep newline separators (including mixed LF/CRLF) out of the line edit.
    const lines = source.split(/(\r?\n)/);
    for (let i = 0; i < lines.length; i += 2) {
        const line = lines[i];
        const { tokens, closed } = scanLineTokens(line);
        const [head, ...args] = tokens.filter((token) => token.value !== "");
        if (!closed || head?.value.toLowerCase() !== "node")
            continue;
        const { positionals, keys } = splitKeyValues(args, 2);
        if (positionals[0] !== nodeId)
            continue;
        let updated = "";
        let end = 0;
        let hasCol = false;
        let hasRow = false;
        for (const token of tokens) {
            const raw = line.slice(token.start, token.end);
            // Match the parser's decoded keys, but leave non-coordinate spans untouched.
            const key = keys.get(token);
            if (key !== "at" && key !== "x" && key !== "y") {
                updated += line.slice(end, token.start);
                if (key === "col" || key === "row") {
                    const spelling = attributeKey(raw) === key ? raw.slice(0, key.length) : key;
                    updated += `${spelling}=${key === "col" ? col : row}`;
                    if (key === "col")
                        hasCol = true;
                    else
                        hasRow = true;
                }
                else {
                    updated += raw;
                }
            }
            end = token.end;
        }
        if (!hasCol)
            updated += ` col=${col}`;
        if (!hasRow)
            updated += ` row=${row}`;
        lines[i] = updated + line.slice(end); // Preserve trailing whitespace and comment.
        return lines.join("");
    }
    return source;
}
/**
 * Set (or, with `null`, remove) a motion directive in `.wp` or JSON source text. Used by
 * the Visual Studio's MOTION panel; everything else in the source is left as it was.
 */
export function updateMotionInSource(source, key, value) {
    if (source.trim().startsWith("{")) {
        let diagram;
        try {
            diagram = JSON.parse(source);
        }
        catch {
            return source;
        }
        if (!isJsonRecord(diagram))
            return source;
        if (value === null)
            delete diagram[key];
        else
            diagram[key] = value;
        return JSON.stringify(diagram, null, 2) + "\n";
    }
    // Lines keep their "\r", if any, so untouched ones come back unchanged.
    const lines = source.split("\n");
    const headers = lines.map((line) => HEADER_RE.exec(line.trim())?.[1].toLowerCase());
    const directive = `${key}: ${value}${source.includes("\r\n") ? "\r" : ""}`;
    // The last one wins when a directive is repeated.
    const current = headers.lastIndexOf(key);
    if (value === null) {
        if (current === -1)
            return source;
        return lines.filter((_, i) => headers[i] !== key).join("\n");
    }
    if (current !== -1) {
        lines[current] = directive;
    }
    else {
        const lastHeader = headers.reduce((last, header, i) => (header ? i : last), -1);
        lines.splice(lastHeader + 1, 0, directive);
    }
    return lines.join("\n");
}
