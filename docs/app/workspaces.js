/**
 * Monorepo workspace discovery helpers. Browser-safe: no Node.js built-ins.
 */
const FALLBACK_GLOBS = ["apps/*", "packages/*"];
/** Drop a `#` comment that is outside quotes and starts a line or follows whitespace. */
function stripYamlComment(line) {
    let quote = "";
    for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (quote) {
            if (ch === quote)
                quote = "";
        }
        else if (ch === '"' || ch === "'") {
            quote = ch;
        }
        else if (ch === "#" && (i === 0 || /\s/.test(line[i - 1]))) {
            return line.slice(0, i);
        }
    }
    return line;
}
function unquote(value) {
    const v = value.trim();
    const quoted = v.length >= 2 && (v[0] === '"' || v[0] === "'") && v.endsWith(v[0]);
    return quoted ? v.slice(1, -1) : v;
}
/** Read only the top-level `packages:` list of a `pnpm-workspace.yaml`. */
export function parsePnpmWorkspaceYaml(text) {
    const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).map((l) => stripYamlComment(l).trimEnd());
    const start = lines.findIndex((l) => /^packages\s*:/.test(l));
    if (start < 0)
        return [];
    let inline = lines[start].replace(/^packages\s*:/, "").trim();
    if (inline.startsWith("[")) {
        for (let i = start + 1; !inline.includes("]") && i < lines.length; i++)
            inline += ` ${lines[i].trim()}`;
        const body = inline.slice(1, inline.lastIndexOf("]"));
        return (body.match(/"[^"]*"|'[^']*'|[^,]+/g) ?? []).map(unquote).filter(Boolean);
    }
    const out = [];
    for (const line of lines.slice(start + 1)) {
        if (!line.trim())
            continue;
        const item = /^\s*-\s+(.+)$/.exec(line);
        if (item) {
            const value = unquote(item[1]);
            if (value)
                out.push(value);
        }
        else if (!/^\s/.test(line)) {
            break;
        }
    }
    return out;
}
function addState(states, state) {
    states.push(state);
    return states.length - 1;
}
function emptyFrag(states) {
    const s = addState(states, { kind: "split", outs: [] });
    return { start: s, end: s };
}
function chainFrags(states, frags) {
    if (frags.length === 0)
        return emptyFrag(states);
    for (let i = 0; i < frags.length - 1; i++) {
        states[frags[i].end] = { kind: "split", outs: [frags[i + 1].start] };
    }
    return { start: frags[0].start, end: frags[frags.length - 1].end };
}
function emitNonDotSegment(states) {
    const end = addState(states, { kind: "split", outs: [] });
    const loop = addState(states, { kind: "split", outs: [] });
    const rest = addState(states, { kind: "step", test: (ch) => ch !== "/", next: loop });
    states[loop] = { kind: "split", outs: [rest, end] };
    const first = addState(states, {
        kind: "step",
        test: (ch) => ch !== "/" && ch !== ".",
        next: loop,
    });
    return { start: first, end };
}
function emitOneOrMoreSegments(states) {
    const firstSeg = emitNonDotSegment(states);
    const slashLoop = addState(states, { kind: "split", outs: [] });
    const end = addState(states, { kind: "split", outs: [] });
    const nextSeg = emitNonDotSegment(states);
    const slash = addState(states, { kind: "step", test: (ch) => ch === "/", next: nextSeg.start });
    states[firstSeg.end] = { kind: "split", outs: [slashLoop] };
    states[nextSeg.end] = { kind: "split", outs: [slashLoop] };
    states[slashLoop] = { kind: "split", outs: [slash, end] };
    return { start: firstSeg.start, end };
}
function emitGlobstar(states, leadingSlash, trailingSlash) {
    const end = addState(states, { kind: "split", outs: [] });
    const start = addState(states, { kind: "split", outs: [] });
    if (leadingSlash && trailingSlash) {
        // `/**/`: either single `/` (0 segments) or `/` + 1+ segments + `/`
        const zeroSlash = addState(states, { kind: "step", test: (ch) => ch === "/", next: end });
        const segs = emitOneOrMoreSegments(states);
        const tailSlash = addState(states, { kind: "step", test: (ch) => ch === "/", next: end });
        states[segs.end] = { kind: "split", outs: [tailSlash] };
        const leadSlash = addState(states, { kind: "step", test: (ch) => ch === "/", next: segs.start });
        states[start] = { kind: "split", outs: [zeroSlash, leadSlash] };
        return { start, end };
    }
    if (leadingSlash) {
        // `/**`: either 0 segments (epsilon) or `/` + 1+ segments
        const segs = emitOneOrMoreSegments(states);
        states[segs.end] = { kind: "split", outs: [end] };
        const leadSlash = addState(states, { kind: "step", test: (ch) => ch === "/", next: segs.start });
        states[start] = { kind: "split", outs: [end, leadSlash] };
        return { start, end };
    }
    if (trailingSlash) {
        // `**/`: either 0 segments (epsilon) or 1+ segments + `/`
        const segs = emitOneOrMoreSegments(states);
        const tailSlash = addState(states, { kind: "step", test: (ch) => ch === "/", next: end });
        states[segs.end] = { kind: "split", outs: [tailSlash] };
        states[start] = { kind: "split", outs: [end, segs.start] };
        return { start, end };
    }
    // standalone `**`: 1+ non-dot segments
    return emitOneOrMoreSegments(states);
}
function findCharClassEnd(src, start, end) {
    let j = start + 1;
    if (j < end && (src[j] === "!" || src[j] === "^"))
        j++;
    if (j < end && src[j] === "]")
        j++;
    while (j < end) {
        if (src[j] === "]")
            return j;
        j++;
    }
    return -1;
}
function compileCharClass(src, openIdx, closeIdx) {
    let j = openIdx + 1;
    let negated = false;
    if (j < closeIdx && (src[j] === "!" || src[j] === "^")) {
        negated = true;
        j++;
    }
    const chars = new Set();
    const ranges = [];
    while (j < closeIdx) {
        if (j + 2 < closeIdx && src[j + 1] === "-") {
            const lo = src.charCodeAt(j);
            const hi = src.charCodeAt(j + 2);
            ranges.push(lo <= hi ? [lo, hi] : [hi, lo]);
            j += 3;
        }
        else {
            chars.add(src[j]);
            j++;
        }
    }
    return (ch, atStart) => {
        if (ch === "/" || (atStart && ch === "."))
            return false;
        let hit = chars.has(ch);
        if (!hit) {
            const code = ch.charCodeAt(0);
            for (const [lo, hi] of ranges) {
                if (code >= lo && code <= hi) {
                    hit = true;
                    break;
                }
            }
        }
        return negated ? !hit : hit;
    };
}
function findBraceGroup(src, openIdx, end) {
    let depth = 1;
    const commas = [];
    for (let j = openIdx + 1; j < end; j++) {
        const ch = src[j];
        if (ch === "[") {
            const closeBracket = findCharClassEnd(src, j, end);
            if (closeBracket >= 0)
                j = closeBracket;
        }
        else if (ch === "{") {
            depth++;
        }
        else if (ch === "}") {
            depth--;
            if (depth === 0) {
                if (commas.length === 0)
                    return null;
                const parts = [];
                let prev = openIdx + 1;
                for (const c of commas) {
                    parts.push([prev, c]);
                    prev = c + 1;
                }
                parts.push([prev, j]);
                return { closeIdx: j, parts };
            }
        }
        else if (ch === "," && depth === 1) {
            commas.push(j);
        }
    }
    return null;
}
function compileSegmentExpr(states, src, start, end) {
    const frags = [];
    let i = start;
    while (i < end) {
        const ch = src[i];
        // `/**/` or `/**`
        if (ch === "/" &&
            i + 2 < end &&
            src[i + 1] === "*" &&
            src[i + 2] === "*" &&
            (i + 3 === end || src[i + 3] === "/")) {
            let j = i + 3;
            while (j + 2 < end && src[j] === "/" && src[j + 1] === "*" && src[j + 2] === "*" && (j + 3 === end || src[j + 3] === "/")) {
                j += 3;
            }
            const trailingSlash = j < end && src[j] === "/";
            frags.push(emitGlobstar(states, true, trailingSlash));
            i = trailingSlash ? j + 1 : j;
            continue;
        }
        // `**/` or standalone `**` at start of expression/segment
        if ((i === start || src[i - 1] === "/") &&
            ch === "*" &&
            i + 1 < end &&
            src[i + 1] === "*" &&
            (i + 2 === end || src[i + 2] === "/")) {
            let j = i + 2;
            while (j + 2 < end && src[j] === "/" && src[j + 1] === "*" && src[j + 2] === "*" && (j + 3 === end || src[j + 3] === "/")) {
                j += 3;
            }
            const trailingSlash = j < end && src[j] === "/";
            frags.push(emitGlobstar(states, false, trailingSlash));
            i = trailingSlash ? j + 1 : j;
            continue;
        }
        if (ch === "*") {
            while (i < end && src[i] === "*")
                i++;
            const loop = addState(states, { kind: "split", outs: [] });
            const endState = addState(states, { kind: "split", outs: [] });
            const step = addState(states, {
                kind: "step",
                test: (c, atStart) => c !== "/" && !(atStart && c === "."),
                next: loop,
            });
            states[loop] = { kind: "split", outs: [step, endState] };
            frags.push({ start: loop, end: endState });
            continue;
        }
        if (ch === "?") {
            const next = addState(states, { kind: "split", outs: [] });
            const s = addState(states, {
                kind: "step",
                test: (c, atStart) => c !== "/" && !(atStart && c === "."),
                next,
            });
            frags.push({ start: s, end: next });
            i++;
            continue;
        }
        if (ch === "[") {
            const closeIdx = findCharClassEnd(src, i, end);
            if (closeIdx >= 0) {
                const test = compileCharClass(src, i, closeIdx);
                const next = addState(states, { kind: "split", outs: [] });
                const s = addState(states, { kind: "step", test, next });
                frags.push({ start: s, end: next });
                i = closeIdx + 1;
                continue;
            }
        }
        if (ch === "{") {
            const brace = findBraceGroup(src, i, end);
            if (brace) {
                const altEnd = addState(states, { kind: "split", outs: [] });
                const altStarts = [];
                for (const [pStart, pEnd] of brace.parts) {
                    const alt = compileSegmentExpr(states, src, pStart, pEnd);
                    states[alt.end] = { kind: "split", outs: [altEnd] };
                    altStarts.push(alt.start);
                }
                const altSplit = addState(states, { kind: "split", outs: altStarts });
                frags.push({ start: altSplit, end: altEnd });
                i = brace.closeIdx + 1;
                continue;
            }
        }
        const next = addState(states, { kind: "split", outs: [] });
        const s = addState(states, { kind: "step", test: (c) => c === ch, next });
        frags.push({ start: s, end: next });
        i++;
    }
    return chainFrags(states, frags);
}
function normalizeGlobPath(value) {
    return value.trim().replace(/^(\.\/)+/, "").replace(/\/+$/, "");
}
/** Linear-time NFA glob match supporting `*`, `**`, `?`, `[...]` and `{...}` without backtracking. */
export function matchWorkspaceGlob(pattern, dir) {
    const pat = normalizeGlobPath(pattern);
    const target = normalizeGlobPath(dir);
    if (!pat)
        return target === "";
    const states = [];
    const frag = compileSegmentExpr(states, pat, 0, pat.length);
    const matchState = addState(states, { kind: "match" });
    states[frag.end] = { kind: "split", outs: [matchState] };
    const addEpsilon = (set, id) => {
        const stack = [id];
        while (stack.length > 0) {
            const cur = stack.pop();
            if (set.has(cur))
                continue;
            set.add(cur);
            const st = states[cur];
            if (st.kind === "split") {
                for (const out of st.outs) {
                    if (!set.has(out))
                        stack.push(out);
                }
            }
        }
    };
    let current = new Set();
    addEpsilon(current, frag.start);
    for (let i = 0; i < target.length; i++) {
        const ch = target[i];
        const atSegmentStart = i === 0 || target[i - 1] === "/";
        const next = new Set();
        for (const id of current) {
            const st = states[id];
            if (st.kind === "step" && st.test(ch, atSegmentStart)) {
                addEpsilon(next, st.next);
            }
        }
        if (next.size === 0)
            return false;
        current = next;
    }
    return current.has(matchState);
}
function declaredGlobs(pkg, pnpmText) {
    const pnpm = pnpmText ? parsePnpmWorkspaceYaml(pnpmText) : [];
    if (pnpm.length > 0)
        return { globs: pnpm, source: "pnpm workspaces" };
    const ws = pkg?.workspaces;
    const list = Array.isArray(ws) ? ws : ws?.packages;
    const globs = Array.isArray(list) ? list.filter((g) => typeof g === "string") : [];
    if (globs.length > 0)
        return { globs, source: "package.json workspaces" };
    return { globs: [...FALLBACK_GLOBS], source: "apps/* + packages/* convention" };
}
/**
 * Workspace globs by priority: pnpm-workspace.yaml, `workspaces[]`, `workspaces.packages`,
 * then the `apps/*` + `packages/*` convention (callers require 2+ matches to treat it as a monorepo).
 */
export function resolveWorkspaceGlobs(pkg, pnpmText) {
    return declaredGlobs(pkg, pnpmText).globs;
}
/** Human-readable origin of the globs returned by `resolveWorkspaceGlobs`. */
export function describeWorkspaceSource(pkg, pnpmText) {
    return declaredGlobs(pkg, pnpmText).source;
}
export function discoverWorkspaceDirs(files, globs) {
    const include = globs.filter((g) => !g.startsWith("!"));
    const exclude = globs.filter((g) => g.startsWith("!")).map((g) => g.slice(1));
    const dirs = new Set();
    for (const file of files) {
        if (!file.endsWith("/package.json"))
            continue;
        const dir = file.slice(0, -"/package.json".length);
        if (dir.split("/").includes("node_modules"))
            continue;
        if (!include.some((g) => matchWorkspaceGlob(g, dir)))
            continue;
        if (exclude.some((g) => matchWorkspaceGlob(g, dir)))
            continue;
        dirs.add(dir);
    }
    return [...dirs].sort((a, b) => a.localeCompare(b));
}
function isRecord(value) {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}
function toWorkspacePackage(dir, raw) {
    let json;
    try {
        json = JSON.parse(raw.replace(/^\uFEFF/, ""));
    }
    catch {
        return undefined;
    }
    if (!isRecord(json))
        return undefined;
    const deps = (v) => (isRecord(v) ? v : undefined);
    return {
        dir,
        name: typeof json.name === "string" && json.name ? json.name : dir.slice(dir.lastIndexOf("/") + 1),
        description: typeof json.description === "string" ? json.description : undefined,
        bin: typeof json.bin === "string" || isRecord(json.bin) ? json.bin : undefined,
        dependencies: deps(json.dependencies),
        devDependencies: deps(json.devDependencies),
        peerDependencies: deps(json.peerDependencies),
    };
}
/**
 * Read up to `limit` package manifests with at most `concurrency` reads in flight.
 * `omitted` counts every directory that did not yield a package.
 */
export async function collectWorkspacePackages(dirs, read, opts) {
    const selected = dirs.slice(0, opts.limit);
    const results = new Array(selected.length);
    let next = 0;
    const worker = async () => {
        while (next < selected.length) {
            const i = next++;
            try {
                const raw = await read(`${selected[i]}/package.json`);
                if (raw !== undefined)
                    results[i] = toWorkspacePackage(selected[i], raw);
            }
            catch {
                // unreadable manifest: counted as omitted
            }
        }
    };
    await Promise.all(Array.from({ length: Math.min(opts.concurrency, selected.length) }, worker));
    const packages = results.filter((p) => p !== undefined);
    return { packages, omitted: dirs.length - packages.length };
}
