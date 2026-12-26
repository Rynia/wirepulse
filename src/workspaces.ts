/**
 * Monorepo workspace discovery helpers. Browser-safe: no Node.js built-ins.
 */

export interface WorkspacePackage {
  dir: string;
  name: string;
  description?: string;
  bin?: string | Record<string, string>;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
}

type WorkspaceManifest = { workspaces?: string[] | { packages?: string[] } };

const FALLBACK_GLOBS = ["apps/*", "packages/*"];

/** Drop a `#` comment that is outside quotes and starts a line or follows whitespace. */
function stripYamlComment(line: string): string {
  let quote = "";
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quote) {
      if (ch === quote) quote = "";
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === "#" && (i === 0 || /\s/.test(line[i - 1]))) {
      return line.slice(0, i);
    }
  }
  return line;
}

function unquote(value: string): string {
  const v = value.trim();
  const quoted = v.length >= 2 && (v[0] === '"' || v[0] === "'") && v.endsWith(v[0]);
  return quoted ? v.slice(1, -1) : v;
}

/** Read only the top-level `packages:` list of a `pnpm-workspace.yaml`. */
export function parsePnpmWorkspaceYaml(text: string): string[] {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).map((l) => stripYamlComment(l).trimEnd());
  const start = lines.findIndex((l) => /^packages\s*:/.test(l));
  if (start < 0) return [];

  let inline = lines[start].replace(/^packages\s*:/, "").trim();
  if (inline.startsWith("[")) {
    for (let i = start + 1; !inline.includes("]") && i < lines.length; i++) inline += ` ${lines[i].trim()}`;
    const body = inline.slice(1, inline.lastIndexOf("]"));
    return (body.match(/"[^"]*"|'[^']*'|[^,]+/g) ?? []).map(unquote).filter(Boolean);
  }

  const out: string[] = [];
  for (const line of lines.slice(start + 1)) {
    if (!line.trim()) continue;
    const item = /^\s*-\s+(.+)$/.exec(line);
    if (item) {
      const value = unquote(item[1]);
      if (value) out.push(value);
    } else if (!/^\s/.test(line)) {
      break;
    }
  }
  return out;
}

type CharTest = (ch: string, atSegmentStart: boolean) => boolean;

type NfaState =
  | { kind: "match" }
  | { kind: "split"; outs: number[] }
  | { kind: "step"; test: CharTest; next: number };

interface Frag {
  start: number;
  end: number;
}

function addState(states: NfaState[], state: NfaState): number {
  states.push(state);
  return states.length - 1;
}

function emptyFrag(states: NfaState[]): Frag {
  const s = addState(states, { kind: "split", outs: [] });
  return { start: s, end: s };
}

function chainFrags(states: NfaState[], frags: Frag[]): Frag {
  if (frags.length === 0) return emptyFrag(states);
  for (let i = 0; i < frags.length - 1; i++) {
    states[frags[i].end] = { kind: "split", outs: [frags[i + 1].start] };
  }
  return { start: frags[0].start, end: frags[frags.length - 1].end };
}

function emitNonDotSegment(states: NfaState[]): Frag {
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

function emitOneOrMoreSegments(states: NfaState[]): Frag {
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

function emitGlobstar(states: NfaState[], leadingSlash: boolean, trailingSlash: boolean): Frag {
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

function findCharClassEnd(src: string, start: number, end: number): number {
  let j = start + 1;
  if (j < end && (src[j] === "!" || src[j] === "^")) j++;
  if (j < end && src[j] === "]") j++;
  while (j < end) {
    if (src[j] === "]") return j;
    j++;
  }
  return -1;
}

function compileCharClass(src: string, openIdx: number, closeIdx: number): CharTest {
  let j = openIdx + 1;
  let negated = false;
  if (j < closeIdx && (src[j] === "!" || src[j] === "^")) {
    negated = true;
    j++;
  }
  const chars = new Set<string>();
  const ranges: Array<[number, number]> = [];
  while (j < closeIdx) {
    if (j + 2 < closeIdx && src[j + 1] === "-") {
      const lo = src.charCodeAt(j);
      const hi = src.charCodeAt(j + 2);
      ranges.push(lo <= hi ? [lo, hi] : [hi, lo]);
      j += 3;
    } else {
      chars.add(src[j]);
      j++;
    }
  }
  return (ch, atStart) => {
    if (ch === "/" || (atStart && ch === ".")) return false;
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

function findBraceGroup(
  src: string,
  openIdx: number,
  end: number
): { closeIdx: number; parts: Array<[number, number]> } | null {
  let depth = 1;
  const commas: number[] = [];
  for (let j = openIdx + 1; j < end; j++) {
    const ch = src[j];
    if (ch === "[") {
      const closeBracket = findCharClassEnd(src, j, end);
      if (closeBracket >= 0) j = closeBracket;
    } else if (ch === "{") {
      depth++;
    } else if (ch === "}") {
      depth--;
      if (depth === 0) {
        if (commas.length === 0) return null;
        const parts: Array<[number, number]> = [];
        let prev = openIdx + 1;
        for (const c of commas) {
          parts.push([prev, c]);
          prev = c + 1;
        }
        parts.push([prev, j]);
        return { closeIdx: j, parts };
      }
    } else if (ch === "," && depth === 1) {
      commas.push(j);
    }
  }
  return null;
}

function compileSegmentExpr(states: NfaState[], src: string, start: number, end: number): Frag {
  const frags: Frag[] = [];
  let i = start;
  while (i < end) {
    const ch = src[i];

    // `/**/` or `/**`
    if (
      ch === "/" &&
      i + 2 < end &&
      src[i + 1] === "*" &&
      src[i + 2] === "*" &&
      (i + 3 === end || src[i + 3] === "/")
    ) {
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
    if (
      (i === start || src[i - 1] === "/") &&
      ch === "*" &&
      i + 1 < end &&
      src[i + 1] === "*" &&
      (i + 2 === end || src[i + 2] === "/")
    ) {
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
      while (i < end && src[i] === "*") i++;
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
        const altStarts: number[] = [];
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

function normalizeGlobPath(value: string): string {
  return value.trim().replace(/^(\.\/)+/, "").replace(/\/+$/, "");
}

/** Linear-time NFA glob match supporting `*`, `**`, `?`, `[...]` and `{...}` without backtracking. */
export function matchWorkspaceGlob(pattern: string, dir: string): boolean {
  const pat = normalizeGlobPath(pattern);
  const target = normalizeGlobPath(dir);
  if (!pat) return target === "";

  const states: NfaState[] = [];
  const frag = compileSegmentExpr(states, pat, 0, pat.length);
  const matchState = addState(states, { kind: "match" });
  states[frag.end] = { kind: "split", outs: [matchState] };

  const addEpsilon = (set: Set<number>, id: number) => {
    const stack = [id];
    while (stack.length > 0) {
      const cur = stack.pop()!;
      if (set.has(cur)) continue;
      set.add(cur);
      const st = states[cur];
      if (st.kind === "split") {
        for (const out of st.outs) {
          if (!set.has(out)) stack.push(out);
        }
      }
    }
  };

  let current = new Set<number>();
  addEpsilon(current, frag.start);

  for (let i = 0; i < target.length; i++) {
    const ch = target[i];
    const atSegmentStart = i === 0 || target[i - 1] === "/";
    const next = new Set<number>();
    for (const id of current) {
      const st = states[id];
      if (st.kind === "step" && st.test(ch, atSegmentStart)) {
        addEpsilon(next, st.next);
      }
    }
    if (next.size === 0) return false;
    current = next;
  }

  return current.has(matchState);
}

function declaredGlobs(
  pkg: WorkspaceManifest | undefined,
  pnpmText: string | undefined
): { globs: string[]; source: string } {
  const pnpm = pnpmText ? parsePnpmWorkspaceYaml(pnpmText) : [];
  if (pnpm.length > 0) return { globs: pnpm, source: "pnpm workspaces" };

  const ws = pkg?.workspaces;
  const list = Array.isArray(ws) ? ws : ws?.packages;
  const globs = Array.isArray(list) ? list.filter((g): g is string => typeof g === "string") : [];
  if (globs.length > 0) return { globs, source: "package.json workspaces" };

  return { globs: [...FALLBACK_GLOBS], source: "apps/* + packages/* convention" };
}

/**
 * Workspace globs by priority: pnpm-workspace.yaml, `workspaces[]`, `workspaces.packages`,
 * then the `apps/*` + `packages/*` convention (callers require 2+ matches to treat it as a monorepo).
 */
export function resolveWorkspaceGlobs(pkg: WorkspaceManifest | undefined, pnpmText?: string): string[] {
  return declaredGlobs(pkg, pnpmText).globs;
}

/** Human-readable origin of the globs returned by `resolveWorkspaceGlobs`. */
export function describeWorkspaceSource(pkg: WorkspaceManifest | undefined, pnpmText?: string): string {
  return declaredGlobs(pkg, pnpmText).source;
}

export function discoverWorkspaceDirs(files: string[], globs: string[]): string[] {
  const include = globs.filter((g) => !g.startsWith("!"));
  const exclude = globs.filter((g) => g.startsWith("!")).map((g) => g.slice(1));
  const dirs = new Set<string>();
  for (const file of files) {
    if (!file.endsWith("/package.json")) continue;
    const dir = file.slice(0, -"/package.json".length);
    if (dir.split("/").includes("node_modules")) continue;
    if (!include.some((g) => matchWorkspaceGlob(g, dir))) continue;
    if (exclude.some((g) => matchWorkspaceGlob(g, dir))) continue;
    dirs.add(dir);
  }
  return [...dirs].sort((a, b) => a.localeCompare(b));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function toWorkspacePackage(dir: string, raw: string): WorkspacePackage | undefined {
  let json: unknown;
  try {
    json = JSON.parse(raw.replace(/^\uFEFF/, ""));
  } catch {
    return undefined;
  }
  if (!isRecord(json)) return undefined;

  const deps = (v: unknown) => (isRecord(v) ? (v as Record<string, string>) : undefined);
  return {
    dir,
    name: typeof json.name === "string" && json.name ? json.name : dir.slice(dir.lastIndexOf("/") + 1),
    description: typeof json.description === "string" ? json.description : undefined,
    bin: typeof json.bin === "string" || isRecord(json.bin) ? (json.bin as WorkspacePackage["bin"]) : undefined,
    dependencies: deps(json.dependencies),
    devDependencies: deps(json.devDependencies),
    peerDependencies: deps(json.peerDependencies),
  };
}

/**
 * Read up to `limit` package manifests with at most `concurrency` reads in flight.
 * `omitted` counts every directory that did not yield a package.
 */
export async function collectWorkspacePackages(
  dirs: string[],
  read: (pkgJsonPath: string) => Promise<string | undefined>,
  opts: { limit: number; concurrency: number }
): Promise<{ packages: WorkspacePackage[]; omitted: number }> {
  const selected = dirs.slice(0, opts.limit);
  const results: Array<WorkspacePackage | undefined> = new Array(selected.length);
  let next = 0;

  const worker = async (): Promise<void> => {
    while (next < selected.length) {
      const i = next++;
      try {
        const raw = await read(`${selected[i]}/package.json`);
        if (raw !== undefined) results[i] = toWorkspacePackage(selected[i], raw);
      } catch {
        // unreadable manifest: counted as omitted
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(opts.concurrency, selected.length) }, worker));

  const packages = results.filter((p): p is WorkspacePackage => p !== undefined);
  return { packages, omitted: dirs.length - packages.length };
}
