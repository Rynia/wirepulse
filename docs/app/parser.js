import { ACCENT_NAMES, THEME_NAMES } from "./themes.js";
const VALID_ACCENTS = new Set(ACCENT_NAMES);
const VALID_THEMES = new Set(THEME_NAMES);
const VALID_FLOWS = new Set(["packet", "dash", "pulse", "solid"]);
const VALID_SPEEDS = new Set(["slow", "normal", "fast"]);
const VALID_CURVES = new Set(["smooth", "ortho", "straight"]);
function parseAccent(val, fallback = "cyan") {
    if (!val)
        return fallback;
    const lower = val.toLowerCase();
    return VALID_ACCENTS.has(lower) ? lower : fallback;
}
function parseTheme(val) {
    if (!val)
        return "auto";
    const lower = val.toLowerCase();
    return VALID_THEMES.has(lower) ? lower : "auto";
}
function parseFlow(val) {
    if (!val)
        return "packet";
    const lower = val.toLowerCase();
    return VALID_FLOWS.has(lower) ? lower : "packet";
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
/**
 * Tokenize a single DSL line preserving quoted strings and key="quoted value" pairs.
 */
function tokenizeLine(line) {
    const tokens = [];
    let current = "";
    let quote = null;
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
            break;
        }
        if (ch === '"' || ch === "'") {
            quote = ch;
            continue;
        }
        if (/\s/.test(ch)) {
            if (current.length > 0) {
                tokens.push(current);
                current = "";
            }
            continue;
        }
        current += ch;
    }
    if (current.length > 0) {
        tokens.push(current);
    }
    return tokens;
}
function splitKeyValues(tokens) {
    const positionals = [];
    const attrs = {};
    for (const tok of tokens) {
        const eqIdx = tok.indexOf("=");
        if (eqIdx > 0 && /^[a-zA-Z_][a-zA-Z0-9_-]*$/.test(tok.slice(0, eqIdx))) {
            const k = tok.slice(0, eqIdx).toLowerCase();
            const v = tok.slice(eqIdx + 1);
            attrs[k] = v;
        }
        else {
            positionals.push(tok);
        }
    }
    return { positionals, attrs };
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
        if (obj.direction === "TB" || obj.direction === "LR") {
            spec.direction = obj.direction;
        }
        if (typeof obj.speed === "string") {
            spec.speed = parseSpeed(obj.speed) ?? "normal";
        }
        if (Array.isArray(obj.groups)) {
            for (const g of obj.groups) {
                if (typeof g?.id === "string") {
                    spec.groups.push({
                        id: g.id,
                        label: typeof g.label === "string" ? g.label : g.id,
                        color: parseAccent(typeof g.color === "string" ? g.color : undefined, "slate"),
                    });
                }
            }
        }
        if (Array.isArray(obj.nodes)) {
            for (const n of obj.nodes) {
                if (typeof n?.id === "string") {
                    spec.nodes.push({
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
            }
        }
        if (Array.isArray(obj.edges)) {
            let idx = 0;
            for (const e of obj.edges) {
                if (typeof e?.from === "string" && typeof e?.to === "string") {
                    spec.edges.push({
                        id: typeof e.id === "string" ? e.id : `edge-${idx++}`,
                        from: e.from,
                        to: e.to,
                        label: typeof e.label === "string" ? e.label : undefined,
                        flow: parseFlow(typeof e.flow === "string" ? e.flow : undefined),
                        speed: parseSpeed(typeof e.speed === "string" ? e.speed : undefined),
                        color: typeof e.color === "string" ? parseAccent(e.color) : undefined,
                        bidir: Boolean(e.bidir),
                        packets: typeof e.packets === "number" ? Math.max(1, Math.min(4, Math.round(e.packets))) : undefined,
                        curve: parseCurve(typeof e.curve === "string" ? e.curve : undefined),
                    });
                }
            }
        }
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
    const groupMap = new Map();
    const lines = source.split(/\r?\n/);
    let edgeIdx = 0;
    for (let i = 0; i < lines.length; i++) {
        const lineNum = i + 1;
        const rawLine = lines[i].trim();
        if (!rawLine || rawLine.startsWith("#") || rawLine.startsWith("//"))
            continue;
        // Key: value header directives (title:, subtitle:, theme:, direction:, speed:)
        const headerMatch = /^(title|subtitle|theme|direction|speed)\s*:\s*(.+)$/i.exec(rawLine);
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
            continue;
        }
        const tokens = tokenizeLine(rawLine);
        if (tokens.length === 0)
            continue;
        const head = tokens[0].toLowerCase();
        // Group declaration: group <id> ["Label"] [color=cyan]
        if (head === "group") {
            const { positionals, attrs } = splitKeyValues(tokens.slice(1));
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
            const { positionals, attrs } = splitKeyValues(tokens.slice(1));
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
            if (nodeMap.has(id)) {
                // Update existing implicitly created or duplicated node
                const existing = nodeMap.get(id);
                Object.assign(existing, node);
            }
            else {
                spec.nodes.push(node);
                nodeMap.set(id, node);
            }
            continue;
        }
        // Edge declaration: <from> -> <to> ["label"] [flow=packet] [speed=fast] [bidir=true] [color=...] [packets=2] [curve=smooth]
        // Also supports: <from> <-> <to> (auto bidir=true) and `edge <from> -> <to>`
        const edgeTokens = head === "edge" ? tokens.slice(1) : tokens;
        const arrowIdx = edgeTokens.findIndex((t) => t === "->" || t === "<->" || t === "-->" || t === "<-->");
        if (arrowIdx === 1 && edgeTokens.length >= 3) {
            const from = edgeTokens[0];
            const arrow = edgeTokens[1];
            const to = edgeTokens[2];
            const { positionals, attrs } = splitKeyValues(edgeTokens.slice(3));
            const label = positionals[0] || attrs.label;
            const bidir = arrow.startsWith("<") || parseBool(attrs.bidir);
            const packetsNum = attrs.packets !== undefined ? Number(attrs.packets) : undefined;
            const edge = {
                id: `edge-${edgeIdx++}`,
                from,
                to,
                label,
                flow: parseFlow(attrs.flow),
                speed: parseSpeed(attrs.speed),
                color: attrs.color ? parseAccent(attrs.color) : undefined,
                bidir,
                packets: packetsNum !== undefined && !Number.isNaN(packetsNum)
                    ? Math.max(1, Math.min(4, Math.round(packetsNum)))
                    : undefined,
                curve: parseCurve(attrs.curve),
            };
            spec.edges.push(edge);
            // Auto-create implicit nodes if referenced before declaration
            for (const nodeId of [from, to]) {
                if (!nodeMap.has(nodeId)) {
                    const implicit = {
                        id: nodeId,
                        label: nodeId,
                        icon: "box",
                        color: "slate",
                    };
                    spec.nodes.push(implicit);
                    nodeMap.set(nodeId, implicit);
                }
            }
            continue;
        }
        errors.push({
            line: lineNum,
            message: `Unrecognized statement: "${rawLine.slice(0, 48)}"`,
        });
    }
    return { spec, errors };
}
/**
 * Update (or insert) `col=X row=Y` on a `node <id>` line in `.wp` source text.
 * Used by the Visual Studio when the user drags nodes onto a new grid cell.
 */
export function updateNodeGridInSource(source, nodeId, col, row) {
    const escapedId = nodeId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const nodeRe = new RegExp(`^(\\s*node\\s+${escapedId}\\b.*)$`, "m");
    const match = nodeRe.exec(source);
    if (!match)
        return source;
    let line = match[1];
    line = line.replace(/\s+at=-?\d+,-?\d+/g, "");
    line = line.replace(/\s+x=-?\d+(?:\.\d+)?/g, "");
    line = line.replace(/\s+y=-?\d+(?:\.\d+)?/g, "");
    if (/\bcol=-?\d+/.test(line)) {
        line = line.replace(/\bcol=-?\d+/, `col=${col}`);
    }
    else {
        line += ` col=${col}`;
    }
    if (/\brow=-?\d+/.test(line)) {
        line = line.replace(/\brow=-?\d+/, `row=${row}`);
    }
    else {
        line += ` row=${row}`;
    }
    return source.replace(nodeRe, line);
}
