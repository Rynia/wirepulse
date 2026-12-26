/**
 * Build a `RepoSnapshot` from a local directory. Node.js only: never export from `browser-core.ts`.
 */
import fs from "node:fs";
import path from "node:path";
import type { RepoSnapshot } from "./repo-analyzer.js";
import {
  collectWorkspacePackages,
  describeWorkspaceSource,
  discoverWorkspaceDirs,
  resolveWorkspaceGlobs,
} from "./workspaces.js";

const SKIP = new Set(["node_modules", ".git", "dist", "dist-test", "build", ".next", "coverage", "__pycache__", "target"]);
const MAX_FILES = 400;
const MAX_DEPTH = 4;
const MAX_LOCAL_WORKSPACE_PACKAGES = 50;
const READ_CONCURRENCY = 4;

function readEntries(dir: string): fs.Dirent[] {
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

function isInsideRoot(realRoot: string, absPath: string): boolean {
  try {
    const real = fs.realpathSync(absPath);
    return real === realRoot || real.startsWith(realRoot + path.sep);
  } catch {
    return false;
  }
}

function walkFiles(root: string, realRoot: string): string[] {
  const files: string[] = [];
  const walk = (cur: string, relBase: string, depth: number) => {
    if (depth > MAX_DEPTH || files.length >= MAX_FILES) return;
    if (!isInsideRoot(realRoot, cur)) return;
    for (const ent of readEntries(cur)) {
      if (SKIP.has(ent.name)) continue;
      const rel = relBase ? `${relBase}/${ent.name}` : ent.name;
      const abs = path.join(cur, ent.name);
      if (ent.isDirectory()) {
        if (isInsideRoot(realRoot, abs)) walk(abs, rel, depth + 1);
      } else if (ent.isFile() && isInsideRoot(realRoot, abs)) {
        files.push(rel);
      }
    }
  };
  walk(root, "", 0);
  return files;
}

/**
 * Collect candidate `package.json` paths by reading each glob's fixed prefix directly,
 * so the general file walk's size and depth caps cannot hide workspace packages.
 */
function findWorkspaceManifests(root: string, realRoot: string, globs: string[]): string[] {
  const found = new Set<string>();
  for (const glob of globs) {
    if (glob.startsWith("!")) continue;
    const segments = glob.replace(/^(\.\/)+/, "").replace(/\/+$/, "").split("/");
    if (segments.includes("..")) continue;
    const wild = segments.findIndex((s) => /[*?[\]{}]/.test(s));
    const prefix = wild < 0 ? segments : segments.slice(0, wild);
    const rest = segments.slice(prefix.length);
    const deep = rest.some((s) => s.includes("**"));
    const maxDepth = deep ? MAX_DEPTH : rest.length;

    const walk = (rel: string, depth: number) => {
      const abs = path.join(root, rel);
      if (!fs.existsSync(abs) || !fs.statSync(abs).isDirectory()) return;
      if (!isInsideRoot(realRoot, abs)) return;
      for (const ent of readEntries(abs)) {
        const child = rel ? `${rel}/${ent.name}` : ent.name;
        const childAbs = path.join(abs, ent.name);
        if (ent.isDirectory()) {
          const skipped = deep ? SKIP.has(ent.name) : ent.name === "node_modules" || ent.name === ".git";
          if (!skipped && depth < maxDepth && isInsideRoot(realRoot, childAbs)) walk(child, depth + 1);
        } else if (ent.name === "package.json" && rel && isInsideRoot(realRoot, childAbs)) {
          found.add(child);
        }
      }
    };
    walk(prefix.join("/"), 0);
  }
  return [...found];
}

export async function buildLocalSnapshot(
  dir: string,
  options: { workspaces?: boolean } = {}
): Promise<RepoSnapshot> {
  const root = path.resolve(dir);
  const realRoot = fs.realpathSync(root);
  const readOpt = (name: string): string | undefined => {
    const p = path.join(root, name);
    if (!fs.existsSync(p) || !isInsideRoot(realRoot, p)) return undefined;
    return fs.statSync(p).isFile() ? fs.readFileSync(p, "utf8") : undefined;
  };

  const pkgRaw = readOpt("package.json");
  let packageJson: RepoSnapshot["packageJson"];
  if (pkgRaw) {
    try {
      packageJson = JSON.parse(pkgRaw);
    } catch {
      // ignore malformed package.json
    }
  }

  const snapshot: RepoSnapshot = {
    name: packageJson?.name || path.basename(root),
    description: packageJson?.description,
    files: walkFiles(root, realRoot),
    packageJson,
    requirementsText: readOpt("requirements.txt") || readOpt("pyproject.toml"),
    goModText: readOpt("go.mod"),
    cargoTomlText: readOpt("Cargo.toml"),
    dockerComposeText: readOpt("docker-compose.yml") || readOpt("compose.yml") || readOpt("compose.yaml"),
    pnpmWorkspaceText: readOpt("pnpm-workspace.yaml"),
  };

  if (options.workspaces !== false) {
    const globs = resolveWorkspaceGlobs(packageJson, snapshot.pnpmWorkspaceText);
    const dirs = discoverWorkspaceDirs(findWorkspaceManifests(root, realRoot, globs), globs);
    if (dirs.length >= 2) {
      const { packages, omitted } = await collectWorkspacePackages(dirs, async (file) => readOpt(file), {
        limit: MAX_LOCAL_WORKSPACE_PACKAGES,
        concurrency: READ_CONCURRENCY,
      });
      snapshot.workspacePackages = packages;
      snapshot.omittedWorkspaces = omitted;
      snapshot.workspaceSource = describeWorkspaceSource(packageJson, snapshot.pnpmWorkspaceText);
    }
  }
  return snapshot;
}
