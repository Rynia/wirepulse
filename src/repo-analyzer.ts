import type { AccentColor } from "./types.js";
import {
  collectWorkspacePackages,
  describeWorkspaceSource,
  discoverWorkspaceDirs,
  resolveWorkspaceGlobs,
  type WorkspacePackage,
} from "./workspaces.js";

/** Root Compose filenames, in precedence order (local and remote analysis). */
export const COMPOSE_FILE_NAMES = ["docker-compose.yml", "compose.yml", "compose.yaml", "docker-compose.yaml"] as const;

const MAX_WORKSPACE_PACKAGES = 12;
const FETCH_CONCURRENCY = 4;
const MAX_INTERNAL_EDGES = 16;

export interface RepoSnapshot {
  name: string;
  description?: string;
  language?: string;
  files: string[];
  packageJson?: {
    name?: string;
    description?: string;
    bin?: unknown;
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
    peerDependencies?: Record<string, string>;
    workspaces?: string[] | { packages?: string[] };
    private?: boolean;
  };
  requirementsText?: string;
  goModText?: string;
  cargoTomlText?: string;
  dockerComposeText?: string;
  pnpmWorkspaceText?: string;
  workspacePackages?: WorkspacePackage[];
  workspaceSource?: string;
  omittedWorkspaces?: number;
  treeTruncated?: boolean;
}

interface DetectedComponent {
  id: string;
  label: string;
  sublabel: string;
  icon: string;
  color: AccentColor;
  badge?: string;
  layer: "client" | "core" | "ai" | "data" | "infra";
  pulse?: boolean;
}

function escapeQuote(s: string): string {
  return s.replace(/"/g, '\\"');
}

function hasAny(set: Set<string>, keys: string[]): boolean {
  return keys.some((k) => set.has(k));
}

function hasFileMatching(files: string[], re: RegExp): boolean {
  return files.some((f) => re.test(f));
}

/**
 * Parse a GitHub repo reference such as:
 * - "owner/repo"
 * - "https://github.com/owner/repo"
 * - "https://github.com/owner/repo.git"
 */
export function parseGitHubRepoRef(input: string): { owner: string; repo: string } | null {
  const trimmed = input.trim().replace(/\/+$/, "").replace(/\.git$/i, "");
  const urlMatch = /^https?:\/\/(?:www\.)?github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)/i.exec(
    trimmed
  );
  if (urlMatch) {
    return { owner: urlMatch[1], repo: urlMatch[2] };
  }
  const shortMatch = /^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/.exec(trimmed);
  if (shortMatch) {
    return { owner: shortMatch[1], repo: shortMatch[2] };
  }
  return null;
}

export type RepoPreset = "architecture" | "stack-card";

export interface RepoGenerateOptions {
  preset?: RepoPreset;
  /** Draw a package graph for monorepos (default: true). */
  workspaces?: boolean;
  /** Override the global `fetch` used by `analyzeGitHubRepo`. */
  fetchImpl?: typeof fetch;
}

function detectClient(deps: Set<string>, hasTauri: boolean): DetectedComponent | undefined {
  if (hasAny(deps, ["next"])) {
    return { id: "web", label: "Next.js App", sublabel: "React SSR / Edge", icon: "browser", color: "cyan", layer: "client", pulse: true };
  } else if (hasAny(deps, ["expo", "react-native"])) {
    return { id: "mobile", label: "Mobile App", sublabel: "React Native · Expo", icon: "mobile", color: "cyan", layer: "client", pulse: true };
  } else if (hasAny(deps, ["react", "react-dom"])) {
    return { id: "web", label: "React SPA", sublabel: hasAny(deps, ["vite"]) ? "Vite Frontend" : "Web Client", icon: "browser", color: "cyan", layer: "client", pulse: true };
  } else if (hasAny(deps, ["vue", "nuxt"])) {
    return { id: "web", label: hasAny(deps, ["nuxt"]) ? "Nuxt App" : "Vue App", sublabel: "Web Client", icon: "browser", color: "emerald", layer: "client", pulse: true };
  } else if (hasAny(deps, ["svelte", "@sveltejs/kit"])) {
    return { id: "web", label: "SvelteKit", sublabel: "Web Client", icon: "browser", color: "orange", layer: "client", pulse: true };
  } else if (hasAny(deps, ["astro"])) {
    return { id: "web", label: "Astro Site", sublabel: "Islands Web App", icon: "browser", color: "violet", layer: "client", pulse: true };
  } else if (hasAny(deps, ["electron", "@tauri-apps/api"]) || hasTauri) {
    return { id: "desktop", label: "Desktop App", sublabel: hasTauri ? "Tauri Native" : "Electron", icon: "browser", color: "cyan", layer: "client", pulse: true };
  }
  return undefined;
}

function detectCore(deps: Set<string>, pyText: string, goText: string, rustText: string): DetectedComponent[] {
  const found: DetectedComponent[] = [];
  if (hasAny(deps, ["@modelcontextprotocol/sdk"]) || pyText.includes("mcp")) {
    found.push({ id: "mcp", label: "MCP Server", sublabel: "JSON-RPC 2.0 Tools", icon: "cpu", color: "violet", badge: "MCP", layer: "core", pulse: true });
  }
  if (hasAny(deps, ["express", "fastify", "hono", "koa", "@nestjs/core"])) {
    const fw = hasAny(deps, ["@nestjs/core"])
      ? "NestJS"
      : hasAny(deps, ["hono"])
        ? "Hono"
        : hasAny(deps, ["fastify"])
          ? "Fastify"
          : "Express";
    found.push({ id: "api", label: `${fw} API`, sublabel: "Node.js Backend", icon: "server", color: "blue", layer: "core", pulse: true });
  } else if (pyText.includes("fastapi") || pyText.includes("django") || pyText.includes("flask")) {
    const fw = pyText.includes("fastapi") ? "FastAPI" : pyText.includes("django") ? "Django" : "Flask";
    found.push({ id: "api", label: `${fw} Server`, sublabel: "Python API", icon: "server", color: "blue", layer: "core", pulse: true });
  } else if (goText.includes("gin-gonic") || goText.includes("gofiber") || goText.includes("labstack/echo")) {
    found.push({ id: "api", label: "Go HTTP API", sublabel: "High-Throughput", icon: "server", color: "cyan", layer: "core", pulse: true });
  } else if (rustText.includes("axum") || rustText.includes("actix-web")) {
    found.push({ id: "api", label: "Rust Service", sublabel: rustText.includes("axum") ? "Axum Runtime" : "Actix Web", icon: "cpu", color: "orange", layer: "core", pulse: true });
  }

  if (hasAny(deps, ["discord.js"]) || pyText.includes("discord")) {
    found.push({ id: "bot", label: "Discord Bot", sublabel: "Gateway Events", icon: "plug", color: "violet", layer: "core", pulse: true });
  }
  if (hasAny(deps, ["graphql", "@apollo/server", "trpc", "@trpc/server"])) {
    found.push({ id: "gql", label: hasAny(deps, ["@trpc/server"]) ? "tRPC Router" : "GraphQL Layer", sublabel: "Typed Schema", icon: "api", color: "violet", layer: "core" });
  }
  if (hasAny(deps, ["three", "@react-three/fiber"])) {
    found.push({ id: "webgl", label: "3D WebGL Engine", sublabel: "Three.js Shaders", icon: "layers", color: "violet", layer: "core" });
  }
  return found;
}

/** Classify one workspace package with the same client -> CLI -> core precedence. */
function detectPackageKind(
  deps: Set<string>,
  bin: unknown,
  opts?: { group?: WorkspaceGroupId; runtimeDeps?: Set<string> }
): { kind: string; icon: string } {
  const uiLibs = ["react", "react-dom", "vue", "svelte"];
  if (
    opts?.group === "packages" &&
    hasAny(deps, uiLibs) &&
    !(opts.runtimeDeps && hasAny(opts.runtimeDeps, uiLibs))
  ) {
    return { kind: "UI Library", icon: "layers" };
  }
  const client = detectClient(deps, deps.has("@tauri-apps/api"));
  if (client) return { kind: client.label, icon: client.icon };
  if (bin) return { kind: "CLI Tool", icon: "terminal" };
  const core = detectCore(deps, "", "", "")[0];
  return core ? { kind: core.label, icon: core.icon } : { kind: "Library", icon: "box" };
}

/**
 * Analyze a repository snapshot (from GitHub public API or local filesystem)
 * and generate a clean, idiomatic animated `wirepulse` `.wp` architecture diagram.
 */
export function generateWirepulseFromSnapshot(
  snapshot: RepoSnapshot,
  options: RepoGenerateOptions = {}
): string {
  const preset: RepoPreset = options.preset || "architecture";
  if ((snapshot.workspacePackages?.length ?? 0) >= 2 && options.workspaces !== false) {
    return generateMonorepoSource(snapshot, preset);
  }
  const lowerFiles = snapshot.files.map((f) => f.toLowerCase());
  const deps = new Set<string>();

  if (snapshot.packageJson) {
    for (const k of Object.keys(snapshot.packageJson.dependencies ?? {})) {
      deps.add(k.toLowerCase());
    }
    for (const k of Object.keys(snapshot.packageJson.devDependencies ?? {})) {
      deps.add(k.toLowerCase());
    }
  }

  const pyText = (snapshot.requirementsText ?? "").toLowerCase();
  const goText = (snapshot.goModText ?? "").toLowerCase();
  const rustText = (snapshot.cargoTomlText ?? "").toLowerCase();
  const composeText = (snapshot.dockerComposeText ?? "").toLowerCase();

  const components: DetectedComponent[] = [];
  const addComp = (c: DetectedComponent) => {
    if (!components.some((x) => x.id === c.id)) components.push(c);
  };

  // --- 1. CLIENT / ENTRYPOINT LAYER ---
  const client = detectClient(deps, rustText.includes("tauri"));
  if (client) {
    addComp(client);
  } else if (hasFileMatching(lowerFiles, /(^|\/)docs\/index\.html$/)) {
    addComp({ id: "studio", label: "Web Studio", sublabel: "Browser UI", icon: "browser", color: "cyan", layer: "client", pulse: true });
  }

  if (snapshot.packageJson?.bin || hasFileMatching(lowerFiles, /(^|\/)cli\.(ts|js|py|go|rs)$/)) {
    addComp({ id: "cli", label: "CLI Entrypoint", sublabel: snapshot.packageJson?.name ? `npx ${snapshot.packageJson.name}` : "Terminal Tool", icon: "terminal", color: "cyan", layer: "client", pulse: true });
  }

  if (hasFileMatching(lowerFiles, /(^|\/)manifest\.json$/) && hasFileMatching(lowerFiles, /background|content/)) {
    addComp({ id: "ext", label: "Browser Extension", sublabel: "Manifest V3", icon: "plug", color: "cyan", layer: "client", pulse: true });
  }

  // --- 2. CORE / API / ENGINE LAYER ---
  for (const c of detectCore(deps, pyText, goText, rustText)) addComp(c);

  // Fallback Core Engine if this is a library/compiler/CLI repo (like wirepulse itself!)
  if (!components.some((c) => c.layer === "core")) {
    const hasParser = hasFileMatching(lowerFiles, /parser|lexer|(?:^|[/\\._-])ast(?:$|[/\\._-])/);
    const hasRenderer = hasFileMatching(lowerFiles, /render|compiler|generator|builder/);
    if (hasParser && hasRenderer) {
      addComp({ id: "parser", label: "DSL / AST Parser", sublabel: "Lexer & Validation", icon: "code", color: "violet", layer: "core", pulse: true });
      addComp({ id: "renderer", label: "Compiler Engine", sublabel: "Output Generator", icon: "cpu", color: "blue", layer: "core" });
    } else {
      const lang = snapshot.language || (snapshot.packageJson ? "TypeScript" : "Core");
      addComp({ id: "core", label: `${snapshot.name} Core`, sublabel: `${lang} Engine`, icon: "cpu", color: "violet", layer: "core", pulse: true });
    }
  }

  // --- 3. AI / ML LAYER ---
  if (hasAny(deps, ["@anthropic-ai/sdk", "openai", "@google/genai", "@google/generative-ai", "ai", "langchain"]) || /\b(openai|anthropic|langchain|transformers|torch)\b/.test(pyText)) {
    const provider = hasAny(deps, ["@anthropic-ai/sdk"]) || pyText.includes("anthropic")
      ? "Anthropic Claude"
      : hasAny(deps, ["@google/genai", "@google/generative-ai"])
        ? "Google Gemini"
        : hasAny(deps, ["openai"]) || pyText.includes("openai")
          ? "OpenAI API"
          : "LLM Runtime";
    addComp({ id: "llm", label: "AI / LLM Engine", sublabel: provider, icon: "sparkles", color: "violet", badge: "AI", layer: "ai", pulse: true });
  }

  // --- 4. DATA & MESSAGING LAYER ---
  if (hasAny(deps, ["@supabase/supabase-js"]) || pyText.includes("supabase")) {
    addComp({ id: "supabase", label: "Supabase", sublabel: "Postgres + Auth", icon: "database", color: "emerald", layer: "data" });
  } else if (hasAny(deps, ["pg", "postgres", "prisma", "@prisma/client", "drizzle-orm", "typeorm"]) || pyText.includes("psycopg") || composeText.includes("postgres")) {
    addComp({ id: "postgres", label: "PostgreSQL", sublabel: hasAny(deps, ["drizzle-orm"]) ? "Drizzle ORM" : hasAny(deps, ["prisma", "@prisma/client"]) ? "Prisma ORM" : "Relational DB", icon: "database", color: "emerald", layer: "data" });
  }
  if (hasAny(deps, ["better-sqlite3", "sqlite3", "expo-sqlite", "sql.js"]) || pyText.includes("sqlite")) {
    addComp({ id: "sqlite", label: "SQLite Store", sublabel: "Local-First DB", icon: "database", color: "emerald", layer: "data" });
  }
  if (hasAny(deps, ["mongoose", "mongodb"]) || pyText.includes("pymongo") || composeText.includes("mongo")) {
    addComp({ id: "mongo", label: "MongoDB", sublabel: "Document Store", icon: "database", color: "emerald", layer: "data" });
  }
  if (hasAny(deps, ["redis", "ioredis", "bullmq", "@upstash/redis"]) || pyText.includes("redis") || composeText.includes("redis")) {
    addComp({ id: "redis", label: "Redis Cache", sublabel: hasAny(deps, ["bullmq"]) ? "Cache + BullMQ" : "In-Memory Store", icon: "bolt", color: "amber", layer: "data" });
  }
  if (hasAny(deps, ["kafkajs", "amqplib", "nats"]) || composeText.includes("kafka") || composeText.includes("rabbitmq")) {
    addComp({ id: "queue", label: "Message Bus", sublabel: composeText.includes("rabbitmq") ? "RabbitMQ" : "Event Stream", icon: "queue", color: "rose", layer: "data" });
  }
  if (hasAny(deps, ["stripe"]) || pyText.includes("stripe")) {
    addComp({ id: "stripe", label: "Stripe Billing", sublabel: "Payments & Webhooks", icon: "shield", color: "amber", layer: "data" });
  }
  if (hasAny(deps, ["@aws-sdk/client-s3"]) || pyText.includes("boto3")) {
    addComp({ id: "s3", label: "Object Storage", sublabel: "S3 / Blob Bucket", icon: "storage", color: "amber", layer: "data" });
  }

  // --- 5. INFRA / DELIVERY LAYER ---
  if (hasFileMatching(lowerFiles, /^\.github\/workflows\/.+\.ya?ml$/)) {
    addComp({ id: "ci", label: "GitHub Actions", sublabel: "CI / Test Pipeline", icon: "check", color: "emerald", badge: "CI", layer: "infra" });
  }
  if (hasFileMatching(lowerFiles, /(^|\/)dockerfile$/)) {
    addComp({ id: "docker", label: "Docker Image", sublabel: "Container Runtime", icon: "box", color: "blue", layer: "infra" });
  }
  if (snapshot.packageJson?.name && !components.some((c) => c.layer === "data")) {
    addComp({ id: "output", label: "Artifacts / Output", sublabel: "Dist & Exports", icon: "layers", color: "emerald", layer: "data" });
  }

  // Ensure at least one client node if none detected
  if (!components.some((c) => c.layer === "client")) {
    addComp({ id: "user", label: "Developer / User", sublabel: "API · CLI · Web", icon: "user", color: "cyan", layer: "client", pulse: true });
  }

  // Cap at 8 crisp nodes for full architecture, or 6 compact nodes for profile stack-card
  const maxNodes = preset === "stack-card" ? 6 : 8;
  const finalNodes = components.slice(0, maxNodes);
  const clients = finalNodes.filter((c) => c.layer === "client");
  const cores = finalNodes.filter((c) => c.layer === "core");
  const ais = finalNodes.filter((c) => c.layer === "ai");
  const datas = finalNodes.filter((c) => c.layer === "data");
  const infras = finalNodes.filter((c) => c.layer === "infra");

  if (preset === "stack-card") {
    const out: string[] = [
      `title: ${snapshot.name} — Tech Stack`,
      `subtitle: ${escapeQuote((snapshot.description || "Auto-generated stack card via wirepulse").slice(0, 74))}`,
      `theme: auto`,
      `direction: LR`,
      `speed: slow`,
      ``,
      `group stack "Stack Overview" color=violet`,
      ``,
    ];
    for (const n of finalNodes) {
      const parts = [
        `node ${n.id} "${escapeQuote(n.label)}"`,
        `sub="${escapeQuote(n.sublabel)}"`,
        `icon=${n.icon}`,
        `color=${n.color}`,
        `group=stack`,
      ];
      if (n.badge) parts.push(`badge="${escapeQuote(n.badge)}"`);
      if (n.pulse) parts.push(`pulse=true`);
      out.push(parts.join(" "));
    }
    out.push("");
    for (let i = 0; i < finalNodes.length - 1; i++) {
      out.push(`${finalNodes[i].id} -> ${finalNodes[i + 1].id} flow=dash color=${finalNodes[i].color}`);
    }
    return out.join("\n") + "\n";
  }

  const activeGroups: Array<{ id: string; label: string; color: AccentColor }> = [];
  if (clients.length > 0) activeGroups.push({ id: "client", label: "Entrypoints", color: "cyan" });
  if (cores.length > 0) activeGroups.push({ id: "core", label: "Core Architecture", color: "violet" });
  if (datas.length + ais.length > 0) activeGroups.push({ id: "data", label: "Services & Data", color: "emerald" });
  if (infras.length > 0) activeGroups.push({ id: "infra", label: "Delivery & CI", color: "blue" });

  const out: string[] = [
    `title: ${snapshot.name} — System Architecture`,
    `subtitle: ${escapeQuote((snapshot.description || "Auto-generated zero-JS animated SVG via wirepulse").slice(0, 82))}`,
    `theme: auto`,
    `direction: LR`,
    `speed: normal`,
    ``,
  ];

  for (const g of activeGroups) {
    out.push(`group ${g.id} "${g.label}" color=${g.color}`);
  }
  out.push("");

  for (const n of finalNodes) {
    const groupId = n.layer === "ai" ? "data" : n.layer;
    const parts = [
      `node ${n.id} "${escapeQuote(n.label)}"`,
      `sub="${escapeQuote(n.sublabel)}"`,
      `icon=${n.icon}`,
      `color=${n.color}`,
      `group=${groupId}`,
    ];
    if (n.badge) parts.push(`badge="${escapeQuote(n.badge)}"`);
    if (n.pulse) parts.push(`pulse=true`);
    out.push(parts.join(" "));
  }

  out.push("");

  // Wire layers cleanly: clients -> first core -> second core (if parser->renderer) -> data/ai/infra
  const primaryCore = cores[0];
  const exitCore = cores[cores.length - 1];

  if (primaryCore) {
    for (const cl of clients) {
      out.push(`${cl.id} -> ${primaryCore.id} "input" flow=packet color=${cl.color} speed=fast`);
    }
    if (cores.length > 1) {
      for (let i = 0; i < cores.length - 1; i++) {
        out.push(`${cores[i].id} -> ${cores[i + 1].id} "transform" flow=packet color=${cores[i].color} packets=2`);
      }
    }
    for (const ai of ais) {
      out.push(`${exitCore.id} <-> ${ai.id} "inference" flow=packet color=violet packets=2`);
    }
    for (const d of datas) {
      const flow = d.id === "redis" ? "dash" : d.id === "queue" ? "pulse" : "packet";
      const label = d.id === "redis" ? "cache" : d.id === "queue" ? "events" : d.id === "output" ? "emit" : "query";
      out.push(`${exitCore.id} -> ${d.id} "${label}" flow=${flow} color=${d.color}`);
    }
    for (const inf of infras) {
      out.push(`${exitCore.id} -> ${inf.id} "verify" flow=dash color=${inf.color}`);
    }
  }

  return out.join("\n") + "\n";
}

type WorkspaceGroupId = "apps" | "packages" | "services" | "other";

const WORKSPACE_GROUPS: Array<{ id: WorkspaceGroupId; label: string; color: AccentColor }> = [
  { id: "apps", label: "Applications", color: "cyan" },
  { id: "packages", label: "Packages", color: "violet" },
  { id: "services", label: "Services", color: "blue" },
  { id: "other", label: "Workspace", color: "emerald" },
];

// `edge` is also a DSL keyword, so it cannot be a bare node id.
const RESERVED_IDS = ["node", "edge", "group", "title", "subtitle", "theme", "direction", "speed", "ci", "docker", "more"];

function workspaceGroupOf(dir: string): WorkspaceGroupId {
  const top = dir.split("/")[0];
  if (top === "apps" || top === "services") return top;
  return top === "packages" || top === "libs" ? "packages" : "other";
}

function toNodeId(name: string, used: Set<string>): string {
  let base = name.toLowerCase().replace(/^@[^/]*\//, "").replace(/[^a-z0-9_]/g, "_");
  if (!base || /^[0-9]/.test(base) || RESERVED_IDS.includes(base)) base = `pkg_${base}`;
  let id = base;
  for (let n = 2; used.has(id); n++) id = `${base}_${n}`;
  used.add(id);
  return id;
}

/** Keep manifest text from breaking out of a single DSL line. */
function cleanText(s: string): string {
  return s.replace(/[\r\n\\=]+/g, " ").trim();
}

function internalEdges(
  packages: WorkspacePackage[]
): Array<{ from: WorkspacePackage; to: WorkspacePackage; priority: number }> {
  const byName = new Map(packages.map((p) => [p.name, p]));
  const edges: Array<{ from: WorkspacePackage; to: WorkspacePackage; priority: number }> = [];
  const seen = new Set<string>();
  const fields = ["dependencies", "peerDependencies", "devDependencies"] as const;
  fields.forEach((field, priority) => {
    for (const from of packages) {
      for (const name of Object.keys(from[field] ?? {}).sort()) {
        const to = byName.get(name);
        const key = `${from.dir}\n${to?.dir}`;
        if (!to || to === from || seen.has(key)) continue;
        seen.add(key);
        edges.push({ from, to, priority });
      }
    }
  });
  return edges;
}

function generateMonorepoSource(snapshot: RepoSnapshot, preset: RepoPreset): string {
  const all = snapshot.workspacePackages ?? [];
  const incoming = new Map<WorkspacePackage, number>();
  for (const e of internalEdges(all)) incoming.set(e.to, (incoming.get(e.to) ?? 0) + 1);

  const rank = (p: WorkspacePackage) => WORKSPACE_GROUPS.findIndex((g) => g.id === workspaceGroupOf(p.dir));
  const sorted = [...all].sort(
    (a, b) =>
      rank(a) - rank(b) ||
      (incoming.get(b) ?? 0) - (incoming.get(a) ?? 0) ||
      a.name.localeCompare(b.name) ||
      a.dir.localeCompare(b.dir)
  );

  const isStack = preset === "stack-card";
  const unread = snapshot.omittedWorkspaces ?? 0;
  const total = sorted.length + unread;
  // A stack card holds 6 nodes in total, so the "+N" node takes one of them.
  const limit = isStack ? (unread > 0 || sorted.length > 6 ? 5 : 6) : 10;
  const kept = sorted.slice(0, limit);
  const hidden = total - kept.length;

  const used = new Set<string>();
  const nodes = kept.map((pkg) => {
    const group = workspaceGroupOf(pkg.dir);
    const runtimeDeps = new Set(Object.keys(pkg.dependencies ?? {}).map((k) => k.toLowerCase()));
    const deps = new Set(
      Object.keys({ ...pkg.dependencies, ...pkg.devDependencies, ...pkg.peerDependencies }).map((k) =>
        k.toLowerCase()
      )
    );
    return {
      pkg,
      group,
      id: toNodeId(pkg.name, used),
      color: WORKSPACE_GROUPS.find((g) => g.id === group)!.color,
      ...detectPackageKind(deps, pkg.bin, { group, runtimeDeps }),
    };
  });
  const byPkg = new Map(nodes.map((n) => [n.pkg, n]));
  const edges = internalEdges(kept).slice(0, MAX_INTERNAL_EDGES);

  const name = cleanText(snapshot.name);
  const subtitle = `${total} packages · ${snapshot.workspaceSource || "workspaces"}`;
  const out: string[] = [];
  if (snapshot.treeTruncated) {
    out.push("# Note: GitHub truncated the file tree, so some packages may be missing.");
  }
  out.push(
    `title: ${name} — ${isStack ? "Tech Stack" : "Monorepo Architecture"}`,
    `subtitle: ${cleanText(subtitle)}`,
    `theme: auto`,
    `direction: LR`,
    `speed: ${isStack ? "slow" : "normal"}`,
    ``
  );

  const lowerFiles = snapshot.files.map((f) => f.toLowerCase());
  const hasCi = !isStack && hasFileMatching(lowerFiles, /^\.github\/workflows\/.+\.ya?ml$/);
  const hasDocker = !isStack && lowerFiles.includes("dockerfile");

  if (isStack) {
    out.push(`group stack "Stack Overview" color=violet`);
  } else {
    for (const g of WORKSPACE_GROUPS) {
      if (nodes.some((n) => n.group === g.id) || (g.id === "other" && hidden > 0)) {
        out.push(`group ${g.id} "${g.label}" color=${g.color}`);
      }
    }
    if (hasCi || hasDocker) out.push(`group infra "Delivery & CI" color=blue`);
  }
  out.push("");

  for (const n of nodes) {
    const parts = [
      `node ${n.id} "${escapeQuote(cleanText(n.pkg.name))}"`,
      `sub="${escapeQuote(n.kind)}"`,
      `icon=${n.icon}`,
      `color=${n.color}`,
      `group=${isStack ? "stack" : n.group}`,
    ];
    const badge = n.pkg.bin ? "CLI" : n.group === "apps" ? "app" : "";
    if (badge) parts.push(`badge="${badge}"`);
    if (n.group === "apps") parts.push(`pulse=true`);
    out.push(parts.join(" "));
  }
  if (hidden > 0) {
    out.push(`node more "+${hidden} packages" icon=layers color=emerald group=${isStack ? "stack" : "other"}`);
  }
  if (hasCi) out.push(`node ci "GitHub Actions" sub="CI / Test Pipeline" icon=check color=emerald badge="CI" group=infra`);
  if (hasDocker) out.push(`node docker "Docker Image" sub="Container Runtime" icon=box color=blue group=infra`);
  out.push("");

  for (const e of edges) {
    const from = byPkg.get(e.from)!;
    const to = byPkg.get(e.to)!;
    const dev = e.priority === 2;
    if (isStack) out.push(`${from.id} -> ${to.id} flow=dash color=${from.color}`);
    else out.push(`${from.id} -> ${to.id} "${dev ? "dev" : "uses"}" flow=${dev ? "dash" : "packet"} color=${from.color}`);
  }
  if (isStack && edges.length === 0) {
    for (let i = 0; i < nodes.length - 1; i++) {
      out.push(`${nodes[i].id} -> ${nodes[i + 1].id} flow=dash color=${nodes[i].color}`);
    }
  }
  if (hasCi) {
    for (const n of nodes) {
      if (n.group === "apps") out.push(`${n.id} -> ci "verify" flow=dash color=emerald`);
    }
  }

  return out.join("\n") + "\n";
}

async function fetchRawFile(
  fetchFn: typeof fetch,
  owner: string,
  repo: string,
  branch: string,
  filePath: string
): Promise<string | undefined> {
  try {
    const res = await fetchFn(
      `https://raw.githubusercontent.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/${encodeURIComponent(branch)}/${filePath.split("/").map(encodeURIComponent).join("/")}`
    );
    if (!res.ok) return undefined;
    return await res.text();
  } catch {
    return undefined;
  }
}

/**
 * Fetch a public GitHub repository's metadata, file tree, and manifests directly
 * via GitHub's CORS-enabled public API (works in both browsers and Node.js!).
 */
export async function analyzeGitHubRepo(
  repoInput: string,
  options: RepoGenerateOptions = {}
): Promise<{
  source: string;
  repoFullName: string;
}> {
  const ref = parseGitHubRepoRef(repoInput);
  if (!ref) {
    throw new Error('Enter a valid GitHub repo like "owner/repo" or "https://github.com/owner/repo".');
  }

  const fetchFn = options.fetchImpl ?? fetch;
  const metaRes = await fetchFn(
    `https://api.github.com/repos/${encodeURIComponent(ref.owner)}/${encodeURIComponent(ref.repo)}`,
    { headers: { Accept: "application/vnd.github+json" } }
  );
  if (metaRes.status === 404) {
    throw new Error(`Repository "${ref.owner}/${ref.repo}" not found (or is private).`);
  }
  if (metaRes.status === 403) {
    throw new Error("GitHub public API rate limit reached (60 req/hr). Try again in a few minutes or run `npx wirepulse repo .` locally.");
  }
  if (!metaRes.ok) {
    throw new Error(`GitHub API error (${metaRes.status}) while loading ${ref.owner}/${ref.repo}.`);
  }

  const meta = (await metaRes.json()) as {
    name?: string;
    full_name?: string;
    description?: string;
    language?: string;
    default_branch?: string;
  };
  const branch = meta.default_branch || "main";

  // Fetch file tree (1 API call)
  let files: string[] = [];
  let allFiles: string[] = [];
  let treeTruncated = false;
  try {
    const treeRes = await fetchFn(
      `https://api.github.com/repos/${encodeURIComponent(ref.owner)}/${encodeURIComponent(ref.repo)}/git/trees/${encodeURIComponent(branch)}?recursive=1`,
      { headers: { Accept: "application/vnd.github+json" } }
    );
    if (treeRes.ok) {
      const treeData = (await treeRes.json()) as { tree?: Array<{ path?: string }>; truncated?: boolean };
      allFiles = (treeData.tree ?? []).map((t) => t.path || "").filter(Boolean);
      files = allFiles.slice(0, 600);
      treeTruncated = treeData.truncated === true;
    }
  } catch {
    // Non-fatal; continue with manifests
  }

  const lowerSet = new Set(allFiles.map((f) => f.toLowerCase()));
  // raw.githubusercontent.com paths are case-sensitive: request root manifests by their exact tree path.
  const rootPaths = new Map(allFiles.filter((f) => !f.includes("/")).map((f) => [f.toLowerCase(), f] as const));
  const cargoPath = rootPaths.get("cargo.toml");
  const composePath = COMPOSE_FILE_NAMES.map((name) => rootPaths.get(name)).find((p) => p !== undefined);
  const [pkgRaw, reqRaw, goRaw, cargoRaw, composeRaw] = await Promise.all([
    lowerSet.size === 0 || lowerSet.has("package.json")
      ? fetchRawFile(fetchFn, ref.owner, ref.repo, branch, "package.json")
      : Promise.resolve(undefined),
    lowerSet.has("requirements.txt")
      ? fetchRawFile(fetchFn, ref.owner, ref.repo, branch, "requirements.txt")
      : lowerSet.has("pyproject.toml")
        ? fetchRawFile(fetchFn, ref.owner, ref.repo, branch, "pyproject.toml")
        : Promise.resolve(undefined),
    lowerSet.has("go.mod") ? fetchRawFile(fetchFn, ref.owner, ref.repo, branch, "go.mod") : Promise.resolve(undefined),
    cargoPath ? fetchRawFile(fetchFn, ref.owner, ref.repo, branch, cargoPath) : Promise.resolve(undefined),
    composePath ? fetchRawFile(fetchFn, ref.owner, ref.repo, branch, composePath) : Promise.resolve(undefined),
  ]);

  let packageJson: RepoSnapshot["packageJson"];
  if (pkgRaw) {
    try {
      packageJson = JSON.parse(pkgRaw) as RepoSnapshot["packageJson"];
    } catch {
      // ignore malformed package.json
    }
  }

  let pnpmWorkspaceText: string | undefined;
  let workspacePackages: WorkspacePackage[] | undefined;
  let workspaceSource: string | undefined;
  let omittedWorkspaces: number | undefined;
  if (options.workspaces !== false) {
    if (allFiles.includes("pnpm-workspace.yaml")) {
      pnpmWorkspaceText = await fetchRawFile(fetchFn, ref.owner, ref.repo, branch, "pnpm-workspace.yaml");
    }
    const dirs = discoverWorkspaceDirs(allFiles, resolveWorkspaceGlobs(packageJson, pnpmWorkspaceText));
    if (dirs.length >= 2) {
      const collected = await collectWorkspacePackages(
        dirs,
        (file) => fetchRawFile(fetchFn, ref.owner, ref.repo, branch, file),
        { limit: MAX_WORKSPACE_PACKAGES, concurrency: FETCH_CONCURRENCY }
      );
      workspacePackages = collected.packages;
      omittedWorkspaces = collected.omitted;
      workspaceSource = describeWorkspaceSource(packageJson, pnpmWorkspaceText);
    }
  }

  const source = generateWirepulseFromSnapshot(
    {
      name: meta.name || ref.repo,
      description: meta.description || packageJson?.description,
      language: meta.language,
      files,
      packageJson,
      requirementsText: reqRaw,
      goModText: goRaw,
      cargoTomlText: cargoRaw,
      dockerComposeText: composeRaw,
      pnpmWorkspaceText,
      workspacePackages,
      workspaceSource,
      omittedWorkspaces,
      treeTruncated,
    },
    options
  );

  return {
    source,
    repoFullName: meta.full_name || `${ref.owner}/${ref.repo}`,
  };
}
