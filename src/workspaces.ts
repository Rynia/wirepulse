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

function normalizeGlobPath(value: string): string {
  return value.trim().replace(/^(\.\/)+/, "").replace(/\/+$/, "");
}

type CharRange = readonly [number, number];
type CharPred = (code: number, atSegStart: boolean) => boolean;

type GlobToken =
  | { t: "lit"; c: string }
  | { t: "star" }
  | { t: "qmark" }
  | { t: "globstar" }
  | { t: "class"; negate: boolean; ranges: CharRange[] }
  | { t: "group"; alts: GlobToken[][] };

interface NfaState {
  eps: number[];
  pred?: CharPred;
  next?: number;
}

/**
 * Find the matching `}` for the `{` at `start` and the top-level comma positions
 * inside it. Returns `undefined` when unbalanced or when there is no top-level comma.
 */
function findBraceGroup(src: string, start: number, end: number): number[] | undefined {
  let depth = 0;
  const commas: number[] = [];
  for (let i = start; i < end; i++) {
    const ch = src[i];
    if (ch === "[") {
      // Skip character classes so `{`, `}` and `,` inside `[...]` are not treated as brace syntax.
      let j = i + 1;
      if (j < end && src[j] === "!") j++;
      if (j < end && src[j] === "]") j++;
      while (j < end && src[j] !== "]") j++;
      if (j < end) i = j;
    } else if (ch === "{") {
      depth++;
    } else if (ch === "}") {
      depth--;
      if (depth === 0) {
        if (commas.length === 0) return undefined;
        return [...commas, i];
      }
    } else if (ch === "," && depth === 1) {
      commas.push(i);
    }
  }
  return undefined;
}

/**
 * Parse a `[...]` character class starting at `start`. Returns `undefined` if unbalanced.
 */
function parseCharClass(src: string, start: number, end: number): { token: GlobToken; next: number } | undefined {
  let i = start + 1;
  let negate = false;
  if (i < end && src[i] === "!") {
    negate = true;
    i++;
  }
  const ranges: CharRange[] = [];
  const first = i;
  while (i < end) {
    const ch = src[i];
    if (ch === "]" && i > first) {
      return { token: { t: "class", negate, ranges }, next: i + 1 };
    }
    const lo = src.charCodeAt(i);
    if (i + 2 < end && src[i + 1] === "-" && src[i + 2] !== "]") {
      const hi = src.charCodeAt(i + 2);
      ranges.push(lo <= hi ? [lo, hi] : [hi, lo]);
      i += 3;
    } else {
      ranges.push([lo, lo]);
      i++;
    }
  }
  return undefined;
}

function parseGlobRange(src: string, start: number, end: number): GlobToken[] {
  const tokens: GlobToken[] = [];
  let i = start;
  while (i < end) {
    const ch = src[i];
    if (ch === "{") {
      const bounds = findBraceGroup(src, i, end);
      if (bounds) {
        const alts: GlobToken[][] = [];
        let segStart = i + 1;
        for (const b of bounds) {
          alts.push(parseGlobRange(src, segStart, b));
          segStart = b + 1;
        }
        tokens.push({ t: "group", alts });
        i = bounds[bounds.length - 1] + 1;
        continue;
      }
      tokens.push({ t: "lit", c: ch });
      i++;
    } else if (ch === "[") {
      const parsed = parseCharClass(src, i, end);
      if (parsed) {
        tokens.push(parsed.token);
        i = parsed.next;
        continue;
      }
      tokens.push({ t: "lit", c: ch });
      i++;
    } else if (ch === "?") {
      tokens.push({ t: "qmark" });
      i++;
    } else if (ch === "*") {
      const atLeftBoundary = i === start || src[i - 1] === "/";
      const isDouble = i + 1 < end && src[i + 1] === "*";
      const atRightBoundary = i + 2 === end || src[i + 2] === "/";
      if (isDouble && atLeftBoundary && atRightBoundary) {
        // Collapse consecutive `/**/**` into a single globstar.
        const n = tokens.length;
        const prev = tokens[n - 1];
        if (n >= 2 && prev.t === "lit" && prev.c === "/" && tokens[n - 2].t === "globstar") {
          tokens.pop();
        } else {
          tokens.push({ t: "globstar" });
        }
        i += 2;
      } else {
        // Collapse consecutive `*` within a segment to avoid redundant states.
        if (tokens.length === 0 || tokens[tokens.length - 1].t !== "star") {
          tokens.push({ t: "star" });
        }
        i++;
      }
    } else {
      tokens.push({ t: "lit", c: ch });
      i++;
    }
  }
  return tokens;
}

const SLASH = "/".charCodeAt(0);
const DOT = ".".charCodeAt(0);

function isNonSlashNonDotStart(code: number, atSegStart: boolean): boolean {
  return code !== SLASH && !(atSegStart && code === DOT);
}

function isNonSlash(code: number): boolean {
  return code !== SLASH;
}

function isChar(ch: string): CharPred {
  const target = ch.charCodeAt(0);
  return (code) => code === target;
}

function buildGlobNfa(pattern: string): { states: NfaState[]; start: number; accept: number } {
  const states: NfaState[] = [];
  const add = (pred?: CharPred, next?: number): number => {
    states.push({ eps: [], pred, next });
    return states.length - 1;
  };
  const link = (from: number, to: number): void => {
    states[from].eps.push(to);
  };

  /** Emit a single non-dot path segment: `[^./][^/]*`. */
  const emitNonDotSegment = (from: number): number => {
    const mid = add();
    const first = add(isNonSlashNonDotStart, mid);
    link(from, first);
    const loop = add(isNonSlash, mid);
    link(mid, loop);
    return mid;
  };

  /** Emit `(nonDotSeg "/")+` starting from `from`. */
  const emitOneOrMoreSegSlashes = (from: number): number => {
    const afterSlash = add();
    const segStart = add();
    link(from, segStart);
    const segEnd = emitNonDotSegment(segStart);
    const slash = add((code) => code === SLASH, afterSlash);
    link(segEnd, slash);
    link(afterSlash, segStart);
    return afterSlash;
  };

  /** Emit `("/" nonDotSeg)+` starting from `from`. */
  const emitOneOrMoreSlashSegs = (from: number): number => {
    const afterSeg = add();
    const loopStart = add();
    link(from, loopStart);
    const afterSlash = add();
    const slash = add((code) => code === SLASH, afterSlash);
    link(loopStart, slash);
    const segEnd = emitNonDotSegment(afterSlash);
    link(segEnd, afterSeg);
    link(afterSeg, loopStart);
    return afterSeg;
  };

  const compileSeq = (tokens: GlobToken[], from: number): number => {
    let cur = from;
    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i];
      const nextTok = tokens[i + 1];
      const next2 = tokens[i + 2];

      // Pattern `/**/`: matches "/" (zero segments) or "/seg1/.../segN/".
      if (tok.t === "lit" && tok.c === "/" && nextTok?.t === "globstar" && next2?.t === "lit" && next2.c === "/") {
        const out = add();
        const zero = add((code) => code === SLASH, out);
        link(cur, zero);
        const many = emitOneOrMoreSlashSegs(cur);
        const closeSlash = add((code) => code === SLASH, out);
        link(many, closeSlash);
        cur = out;
        i += 2;
        continue;
      }

      // Pattern `/**` (not followed by "/"): matches empty (e.g. `packages/**` matches `packages`) or "/seg1/.../segN".
      if (tok.t === "lit" && tok.c === "/" && nextTok?.t === "globstar") {
        const out = add();
        link(cur, out);
        const many = emitOneOrMoreSlashSegs(cur);
        link(many, out);
        cur = out;
        i += 1;
        continue;
      }

      // Pattern `**/` (leading or after brace start): matches empty or "seg1/.../segN/".
      if (tok.t === "globstar" && nextTok?.t === "lit" && nextTok.c === "/") {
        const out = add();
        link(cur, out);
        const many = emitOneOrMoreSegSlashes(cur);
        link(many, out);
        cur = out;
        i += 1;
        continue;
      }

      // Standalone `**`: matches empty or "seg1(/seg2)*".
      if (tok.t === "globstar") {
        const out = add();
        link(cur, out);
        const firstEnd = emitNonDotSegment(cur);
        link(firstEnd, out);
        const restStart = add();
        link(firstEnd, restStart);
        const restEnd = emitOneOrMoreSlashSegs(restStart);
        link(restEnd, out);
        cur = out;
        continue;
      }

      if (tok.t === "lit") {
        const out = add();
        const s = add(isChar(tok.c), out);
        link(cur, s);
        cur = out;
      } else if (tok.t === "qmark") {
        const out = add();
        const s = add(isNonSlashNonDotStart, out);
        link(cur, s);
        cur = out;
      } else if (tok.t === "star") {
        const loop = add();
        link(cur, loop);
        const step = add(isNonSlashNonDotStart, loop);
        link(loop, step);
        cur = loop;
      } else if (tok.t === "class") {
        const out = add();
        const { negate, ranges } = tok;
        const pred: CharPred = (code, atSegStart) => {
          if (code === SLASH) return false;
          if (negate && atSegStart && code === DOT) return false;
          let matched = false;
          for (const [lo, hi] of ranges) {
            if (code >= lo && code <= hi) {
              matched = true;
              break;
            }
          }
          return negate ? !matched : matched;
        };
        const s = add(pred, out);
        link(cur, s);
        cur = out;
      } else if (tok.t === "group") {
        const out = add();
        for (const alt of tok.alts) {
          const branchStart = add();
          link(cur, branchStart);
          const branchEnd = compileSeq(alt, branchStart);
          link(branchEnd, out);
        }
        cur = out;
      }
    }
    return cur;
  };

  const start = add();
  const accept = compileSeq(parseGlobRange(pattern, 0, pattern.length), start);
  return { states, start, accept };
}

/**
 * Linear-time Thompson NFA glob matcher supporting `*`, `**`, `?`, `[...]` / `[!...]`,
 * and nested `{a,b}` brace alternatives without exponential backtracking.
 */
export function matchWorkspaceGlob(pattern: string, dir: string): boolean {
  const pat = normalizeGlobPath(pattern);
  const input = normalizeGlobPath(dir);
  const { states, start, accept } = buildGlobNfa(pat);
  const n = states.length;

  let cur: number[] = [];
  let next: number[] = [];
  const seen = new Int32Array(n);
  const stack: number[] = [];
  let gen = 0;

  const addClosure = (target: number[], root: number): void => {
    stack.push(root);
    while (stack.length > 0) {
      const s = stack.pop()!;
      if (seen[s] === gen) continue;
      seen[s] = gen;
      target.push(s);
      for (const e of states[s].eps) {
        if (seen[e] !== gen) stack.push(e);
      }
    }
  };

  gen++;
  addClosure(cur, start);

  for (let i = 0; i < input.length; i++) {
    if (cur.length === 0) return false;
    const code = input.charCodeAt(i);
    const atSegStart = i === 0 || input.charCodeAt(i - 1) === SLASH;
    gen++;
    next.length = 0;
    for (let j = 0; j < cur.length; j++) {
      const st = states[cur[j]];
      if (st.pred && st.next !== undefined && st.pred(code, atSegStart)) {
        addClosure(next, st.next);
      }
    }
    const tmp = cur;
    cur = next;
    next = tmp;
  }

  for (let j = 0; j < cur.length; j++) {
    if (cur[j] === accept) return true;
  }
  return false;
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
