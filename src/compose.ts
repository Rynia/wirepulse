import type { AccentColor, ImportResult, ImportWarning } from "./types.js";

export interface ComposeService {
  name: string;
  image?: string;
  ports: string[];
  dependsOn: string[];
  /** Edge labels for dependencies whose `condition` is more than "started", by service name. */
  dependencyLabels?: Map<string, string>;
  /** Dependencies marked `required: false`, by service name. */
  optionalDependencies?: Set<string>;
  volumes: string[];
  networks: string[];
}

export interface ComposeConvertOptions {
  title?: string;
  subtitle?: string;
  theme?: string;
}

const IMAGE_RULES: Array<{
  pattern: RegExp;
  icon: string;
  color: AccentColor;
  role: string;
  group: "edge" | "app" | "data";
}> = [
  { pattern: /postgres|pgvector|timescaledb|postgis/i, icon: "database", color: "emerald", role: "PostgreSQL", group: "data" },
  { pattern: /mysql|mariadb/i, icon: "database", color: "emerald", role: "SQL Database", group: "data" },
  { pattern: /mongo/i, icon: "database", color: "emerald", role: "MongoDB", group: "data" },
  { pattern: /redis|valkey|dragonfly|keydb/i, icon: "bolt", color: "amber", role: "Redis Cache", group: "data" },
  { pattern: /kafka|redpanda/i, icon: "queue", color: "rose", role: "Kafka Bus", group: "data" },
  { pattern: /rabbitmq|nats/i, icon: "queue", color: "rose", role: "Message Queue", group: "data" },
  { pattern: /nginx|traefik|caddy|haproxy|envoy/i, icon: "globe", color: "cyan", role: "Reverse Proxy", group: "edge" },
  { pattern: /grafana/i, icon: "chart", color: "orange", role: "Grafana", group: "edge" },
  { pattern: /prometheus/i, icon: "chart", color: "amber", role: "Prometheus", group: "edge" },
  { pattern: /fastapi|uvicorn|gunicorn/i, icon: "server", color: "violet", role: "FastAPI", group: "app" },
  { pattern: /nextjs|next\b/i, icon: "browser", color: "cyan", role: "Next.js", group: "edge" },
  { pattern: /python/i, icon: "code", color: "blue", role: "Python Service", group: "app" },
  { pattern: /node/i, icon: "server", color: "blue", role: "Node.js Service", group: "app" },
  { pattern: /minio|s3|localstack/i, icon: "storage", color: "amber", role: "Object Storage", group: "data" },
  { pattern: /elasticsearch|opensearch|qdrant|meilisearch/i, icon: "search", color: "cyan", role: "Search Index", group: "data" },
];

/** `depends_on` conditions that say more than "started", and the edge label for each. */
const CONDITION_LABELS = new Map([
  ["service_healthy", "healthy"],
  ["service_completed_successfully", "completed successfully"],
]);

/** Long-form `depends_on` options that mean the same as leaving them out. */
const DEFAULT_DEPENDENCY_OPTIONS = new Map([
  ["condition", "service_started"],
  ["restart", "false"],
  ["required", "true"],
]);

function sanitizeId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_]/g, "_").replace(/^_+/, "");
  return cleaned || "svc";
}

function escapeQuote(s: string): string {
  return s.replace(/"/g, '\\"');
}

function stripQuotes(s: string): string {
  const t = s.trim();
  if ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'"))) {
    return t.slice(1, -1);
  }
  return t;
}

function splitTopLevelColon(entry: string): [string, string] | null {
  let quote: "'" | '"' | null = null;
  let escaped = false;
  for (let i = 0; i < entry.length; i++) {
    const ch = entry[i];
    if (quote === '"') {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        quote = null;
      }
      continue;
    }
    if (quote === "'") {
      if (ch === "'") quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === ":") {
      return [entry.slice(0, i).trim(), entry.slice(i + 1).trim()];
    }
  }
  return null;
}

/**
 * Split a YAML flow mapping (`{a: ..., b: ...}`) into top-level comma-separated entries
 * in linear time, tracking single/double quotes and nested brace/bracket depth.
 */
function parseFlowMappingEntries(raw: string): { entries: string[]; unclosed: boolean; trailing: boolean } {
  const entries: string[] = [];
  let quote: "'" | '"' | null = null;
  let escaped = false;
  let braceDepth = 0;
  let bracketDepth = 0;
  let entryStart = 1;

  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (quote === '"') {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        quote = null;
      }
      continue;
    }
    if (quote === "'") {
      if (ch === "'") quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === "{") {
      braceDepth++;
      if (braceDepth === 1) entryStart = i + 1;
    } else if (ch === "}") {
      braceDepth--;
      if (braceDepth === 0) {
        const tail = raw.slice(entryStart, i).trim();
        if (tail) entries.push(tail);
        return { entries, unclosed: false, trailing: raw.slice(i + 1).trim().length > 0 };
      }
    } else if (ch === "[") {
      bracketDepth++;
    } else if (ch === "]" && bracketDepth > 0) {
      bracketDepth--;
    } else if (ch === "," && braceDepth === 1 && bracketDepth === 0) {
      const item = raw.slice(entryStart, i).trim();
      if (item) entries.push(item);
      entryStart = i + 1;
    }
  }

  const tail = raw.slice(entryStart).trim();
  if (tail) entries.push(tail);
  return { entries, unclosed: true, trailing: false };
}

/**
 * Detect whether raw text looks like a Docker Compose YAML file.
 */
export function isDockerComposeSource(text: string): boolean {
  return /(^|\n)\s*services\s*:/m.test(text) && /(image|build|ports|depends_on)\s*:/m.test(text);
}

interface PendingPort {
  hostIp?: string;
  published?: string;
  target?: string;
  protocol?: string;
}

function formatLongPort(port: PendingPort): string | null {
  const target = port.target?.trim();
  const published = port.published?.trim();
  const hostIp = port.hostIp?.trim();
  const protocol = port.protocol?.trim();
  let spec: string;
  if (published && target) {
    spec = hostIp ? `${hostIp}:${published}:${target}` : `${published}:${target}`;
  } else if (published) {
    spec = hostIp ? `${hostIp}:${published}` : published;
  } else if (target) {
    spec = target;
  } else {
    return null;
  }
  return protocol ? `${spec}/${protocol}` : spec;
}

function parsePortEntryField(port: PendingPort, entry: string): boolean {
  const kv = /^(host_ip|published|target|protocol)\s*:\s*(.+)$/.exec(entry);
  if (!kv) return false;
  const key = kv[1];
  const value = stripQuotes(kv[2]);
  if (!value) return true;
  if (key === "host_ip") port.hostIp = value;
  else if (key === "published") port.published = value;
  else if (key === "target") port.target = value;
  else if (key === "protocol") port.protocol = value;
  return true;
}

/** Split a port spec on top-level `:` only, so `${VAR:-default}` stays in one piece. */
function splitPortSpec(spec: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < spec.length; i++) {
    const ch = spec[i];
    if (ch === "{") depth++;
    else if (ch === "}") depth = Math.max(0, depth - 1);
    else if (ch === ":" && depth === 0) {
      parts.push(spec.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(spec.slice(start));
  return parts;
}

/** `${VAR:-8080}` / `${VAR-8080}` -> `8080`; anything else (no default, `:?message`) stays as written. */
function portValue(part: string): string {
  const match = /^\$\{[A-Za-z_][A-Za-z0-9_]*:?-([^{}]*)\}$/.exec(part);
  return match ? match[1] : part;
}

function extractHostPort(portSpec: string): string | undefined {
  const withoutProto = portSpec.trim().replace(/\/(tcp|udp|sctp)$/i, "");
  // Handle IPv6 host binding like [::1]:8080:80
  const ipv6Match = /^\[[^\]]+\]:([^:]+):[^:]+$/.exec(withoutProto);
  if (ipv6Match) return ipv6Match[1];
  const parts = splitPortSpec(withoutProto);
  if (parts.length >= 3) {
    // e.g. 127.0.0.1:8080:80 -> 8080
    return portValue(parts[parts.length - 2]);
  }
  return portValue(parts[0]) || undefined;
}

/**
 * Zero-dependency parser for the core subset of Docker Compose YAML
 * (`services`, `image`, `depends_on`, `ports`, named volumes, and networks).
 *
 * Pass `warnings` to collect the lines whose meaning is lost in conversion.
 */
export function parseDockerCompose(
  yamlText: string,
  warnings: ImportWarning[] = []
): ComposeService[] {
  const lines = yamlText.replace(/\r\n/g, "\n").split("\n");
  const services: ComposeService[] = [];

  let inServices = false;
  let servicesIndent = 0;
  let serviceIndent: number | null = null;
  let current: ComposeService | null = null;
  let propertyIndent: number | null = null;
  let section: "depends_on" | "ports" | "networks" | "volumes" | null = null;
  let sectionIndent = 0;
  let dependsOnChildIndent: number | null = null;
  let portItemIndent: number | null = null;
  let pendingPort: PendingPort | null = null;
  let pendingVolume: { type?: string; source?: string } | null = null;

  const readVolumeField = (entry: string): void => {
    const field = /^(type|source)\s*:\s*(.+)$/.exec(entry);
    if (pendingVolume && field) {
      if (field[1] === "type") pendingVolume.type = stripQuotes(field[2]);
      else pendingVolume.source = stripQuotes(field[2]);
    }
  };

  const readShortVolume = (value: string): void => {
    const item = stripQuotes(value);
    const name = /^([A-Za-z0-9_.-]+):\//.exec(item)?.[1];
    if (current && name && !/^[A-Za-z]:[\\/].*:.*[\\/]/.test(item)) current.volumes.push(name);
  };

  const flushPendingVolume = (): void => {
    if (current && pendingVolume?.type === "volume" && pendingVolume.source) {
      current.volumes.push(pendingVolume.source);
    }
    pendingVolume = null;
  };

  const flushPendingPort = (): void => {
    if (current && pendingPort) {
      const formatted = formatLongPort(pendingPort);
      if (formatted) current.ports.push(formatted);
    }
    pendingPort = null;
  };

  let lineNo = 0;
  const dependencyRefs: Array<{ name: string; line: number; source: string }> = [];
  const warn = (message: string): void => {
    warnings.push({ line: lineNo, message, source: lines[lineNo - 1].trim() });
  };
  let dependency: string | null = null;
  const addDependency = (name: string): void => {
    dependency = name;
    current?.dependsOn.push(name);
    dependencyRefs.push({ name, line: lineNo, source: lines[lineNo - 1].trim() });
  };

  // Keep a condition and `required: false` for the edge label; report other options that change behavior
  // but have no place in the diagram.
  const readDependencyOption = (entry: string): void => {
    const split = splitTopLevelColon(entry);
    const key = split ? stripQuotes(split[0]) : "";
    const validKey = /^[A-Za-z0-9_.-]+$/.test(key);
    const value = split ? stripQuotes(split[1]) : "";
    const label = validKey && key === "condition" ? CONDITION_LABELS.get(value) : undefined;
    if (label && current && dependency !== null) {
      (current.dependencyLabels ??= new Map()).set(dependency, label);
    } else if (validKey && key === "required" && value === "false" && current && dependency !== null) {
      (current.optionalDependencies ??= new Set()).add(dependency);
    } else if (!validKey || DEFAULT_DEPENDENCY_OPTIONS.get(key) !== value) {
      warn(`\`depends_on\` option \`${validKey ? key : entry}\` is not represented in the diagram`);
    }
  };

  // `include` may appear before or after `services:`, so scan every line.
  for (const [index, rawLine] of lines.entries()) {
    if (/^include\s*:/.test(rawLine)) {
      lineNo = index + 1;
      warn("Top-level `include` is not followed; included services are missing");
    }
  }

  for (const [index, rawLine] of lines.entries()) {
    lineNo = index + 1;
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    const indent = rawLine.search(/\S/);
    const clean = trimmed.replace(/\s+#.*$/, "");

    if (!inServices) {
      if (/^services\s*:\s*$/.test(clean)) {
        inServices = true;
        servicesIndent = indent;
      }
      continue;
    }

    if (indent <= servicesIndent) {
      flushPendingPort();
      flushPendingVolume();
      inServices = false;
      current = null;
      section = null;
      break;
    }

    if (serviceIndent === null && /^[A-Za-z0-9_.-]+\s*:/.test(clean)) {
      serviceIndent = indent;
    }

    if (serviceIndent !== null && indent === serviceIndent && /^[A-Za-z0-9_.-]+\s*:/.test(clean)) {
      flushPendingPort();
      flushPendingVolume();
      const name = clean.slice(0, clean.indexOf(":")).trim();
      current = { name, ports: [], dependsOn: [], volumes: [], networks: [] };
      propertyIndent = null;
      services.push(current);
      const inline = clean.slice(clean.indexOf(":") + 1).trim();
      if (inline && !/^&\S+$/.test(inline)) {
        warn(`Inline definition of service \`${name}\` is not parsed`);
      }
      section = null;
      dependsOnChildIndent = null;
      portItemIndent = null;
      continue;
    }

    if (!current || serviceIndent === null) continue;

    if (indent > serviceIndent) {
      if (section && (indent > sectionIndent || (indent === sectionIndent && /^-\s/.test(clean)))) {
        if (section === "networks" || section === "depends_on") {
          const add =
            section === "networks"
              ? (name: string) => current!.networks.push(name)
              : addDependency;
          if (dependsOnChildIndent === null) {
            dependsOnChildIndent = indent;
          }
          if (indent === dependsOnChildIndent) {
            const listMatch = /^-\s*(.+)$/.exec(clean);
            if (listMatch) {
              add(stripQuotes(listMatch[1]));
              continue;
            }
            const mapMatch = /^([A-Za-z0-9_.-]+)\s*:\s*(.*)$/.exec(clean);
            if (mapMatch) {
              add(mapMatch[1]);
              const rest = mapMatch[2].trim();
              if (section === "depends_on" && rest.startsWith("{")) {
                const parsed = parseFlowMappingEntries(rest);
                if (parsed.unclosed || parsed.trailing) {
                  warn(`Unclosed \`depends_on\` flow mapping for \`${mapMatch[1]}\``);
                }
                for (const part of parsed.entries) {
                  readDependencyOption(part);
                }
              } else if (section === "depends_on" && rest && !/^&\S+$/.test(rest)) {
                warn(`Inline \`depends_on\` options for \`${mapMatch[1]}\` are not represented in the diagram`);
              }
              continue;
            }
          }
          // Nested long-form keys are dropped; report the ones that change behavior.
          if (section === "depends_on") {
            if (indent === dependsOnChildIndent) {
              warn("Unparsed `depends_on` entry ignored");
            } else {
              readDependencyOption(clean);
            }
          }
          continue;
        } else if (section === "volumes") {
          const listMatch = /^-\s*(.+)$/.exec(clean);
          if (listMatch && (portItemIndent === null || indent === portItemIndent)) {
            flushPendingVolume();
            portItemIndent = indent;
            const item = listMatch[1].trim();
            if (item.startsWith("{") && item.endsWith("}")) {
              pendingVolume = {};
              for (const part of item.slice(1, -1).split(",")) readVolumeField(part.trim());
              flushPendingVolume();
            } else if (/^[A-Za-z_]+\s*:\s+/.test(item)) {
              pendingVolume = {};
              readVolumeField(item);
            } else {
              readShortVolume(item);
            }
          } else if (pendingVolume && portItemIndent !== null && indent === portItemIndent + 2) {
            readVolumeField(clean);
          }
          continue;
        } else if (section === "ports") {
          const listMatch = /^-\s*(.+)$/.exec(clean);
          if (listMatch && (portItemIndent === null || indent === portItemIndent)) {
            flushPendingPort();
            portItemIndent = indent;
            const item = listMatch[1].trim();
            // Inline flow-mapping: { target: 5432, published: "5432", protocol: tcp }
            if (item.startsWith("{") && item.endsWith("}")) {
              const flowPort: PendingPort = {};
              for (const part of item.slice(1, -1).split(",")) {
                parsePortEntryField(flowPort, part.trim());
              }
              const formatted = formatLongPort(flowPort);
              if (formatted) current.ports.push(formatted);
              continue;
            }
            // Start of multi-line long-syntax object: - target: 5432
            const longPort: PendingPort = {};
            if (parsePortEntryField(longPort, item)) {
              pendingPort = longPort;
              continue;
            }
            current.ports.push(stripQuotes(item));
            continue;
          }
          if (pendingPort && (portItemIndent === null || indent > portItemIndent)) {
            if (parsePortEntryField(pendingPort, clean)) {
              continue;
            }
            // Ignore unrecognized long-syntax keys (e.g. mode, name, app_protocol)
            continue;
          }
        }
      }

      if (indent <= sectionIndent) {
        flushPendingPort();
        flushPendingVolume();
        section = null;
        dependsOnChildIndent = null;
        portItemIndent = null;
      }

      if (propertyIndent === null && /^[A-Za-z0-9_.-]+\s*:/.test(clean)) propertyIndent = indent;
      if (indent !== propertyIndent) continue;

      const lost = /^(<<|links|external_links|extends|network_mode|volumes_from)\s*:/.exec(clean);
      if (lost) {
        warn(`\`${lost[1]}\` is not supported; its relationships or settings are missing`);
      }
      const flow = /^(depends_on|ports|networks|volumes)\s*:\s*(\S.*)$/.exec(clean);
      // Inline forms the branches below read: `[...]` for lists and `{...}` for `depends_on`.
      if (
        flow &&
        !/^&\S+$/.test(flow[2]) &&
        (flow[1] === "ports" ||
          (flow[1] === "depends_on" ? !/^(\[.*\]|\{.*)$/.test(flow[2]) : !/^\[.*\]$/.test(flow[2])))
      ) {
        warn(`Inline \`${flow[1]}\` value is not parsed`);
      }

      const volumesMatch = /^volumes\s*:\s*\[(.*)\]$/.exec(clean);
      if (volumesMatch) {
        for (const item of volumesMatch[1].split(",")) readShortVolume(item);
        section = null;
        continue;
      }

      const networksMatch = /^networks\s*:\s*\[(.*)\]$/.exec(clean);
      if (networksMatch) {
        current.networks.push(...networksMatch[1].split(",").map(stripQuotes).filter(Boolean));
        section = null;
        continue;
      }

      if (/^(networks|volumes)\s*:\s*$/.test(clean)) {
        section = clean.startsWith("networks") ? "networks" : "volumes";
        sectionIndent = indent;
        dependsOnChildIndent = null;
        portItemIndent = null;
        continue;
      }

      const imageMatch = /^image\s*:\s*(.+)$/.exec(clean);
      if (imageMatch) {
        current.image = stripQuotes(imageMatch[1]);
        section = null;
        continue;
      }

      if (/^depends_on\s*:/.test(clean)) {
        const inlineMatch = /^depends_on\s*:\s*\[(.*)\]$/.exec(clean);
        const flowMapMatch = /^depends_on\s*:\s*(\{.*)$/.exec(clean);
        if (inlineMatch) {
          for (const item of inlineMatch[1].split(",")) {
            const dep = stripQuotes(item);
            if (dep) addDependency(dep);
          }
          section = null;
        } else if (flowMapMatch) {
          const parsed = parseFlowMappingEntries(flowMapMatch[1]);
          if (parsed.unclosed || parsed.trailing) {
            warn("Unclosed or multi-line `depends_on` flow mapping is only partly supported");
          }
          for (const entry of parsed.entries) {
            const pair = splitTopLevelColon(entry);
            const dep = pair ? stripQuotes(pair[0]) : "";
            if (!pair || !dep) {
              warn("Unparsed `depends_on` entry ignored");
              continue;
            }
            if (dep === "<<") {
              warn("`<<` is not supported in `depends_on`");
              continue;
            }
            addDependency(dep);
            const rest = pair[1];
            if (rest.startsWith("{")) {
              const nested = parseFlowMappingEntries(rest);
              if (nested.unclosed || nested.trailing) {
                warn(`Unclosed \`depends_on\` flow mapping for \`${dep}\``);
              }
              for (const opt of nested.entries) {
                readDependencyOption(opt);
              }
            } else if (rest && !/^&\S+$/.test(rest)) {
              warn(`Inline \`depends_on\` options for \`${dep}\` are not represented in the diagram`);
            }
          }
          section = parsed.unclosed ? "depends_on" : null;
          sectionIndent = indent;
          dependsOnChildIndent = null;
        } else {
          section = "depends_on";
          sectionIndent = indent;
          dependsOnChildIndent = null;
        }
        continue;
      }

      if (/^ports\s*:/.test(clean)) {
        section = "ports";
        sectionIndent = indent;
        portItemIndent = null;
        continue;
      }

      if (/^[A-Za-z0-9_.-]+\s*:/.test(clean)) {
        section = null;
      }
    }
  }

  flushPendingPort();
  flushPendingVolume();

  const known = new Set(services.map((s) => s.name));
  for (const { name, line, source } of dependencyRefs) {
    if (!known.has(name)) {
      warnings.push({ line, message: `Dependency \`${name}\` is not a defined service; edge dropped`, source });
    }
  }
  warnings.sort((a, b) => a.line - b.line);
  return services;
}

function classifyService(svc: ComposeService): {
  icon: string;
  color: AccentColor;
  role: string;
  group: "edge" | "app" | "data";
} {
  const hint = `${svc.name} ${svc.image ?? ""}`;
  for (const rule of IMAGE_RULES) {
    if (rule.pattern.test(hint)) {
      return {
        icon: rule.icon,
        color: rule.color,
        role: rule.role,
        group: rule.group,
      };
    }
  }
  return {
    icon: "box",
    color: "violet",
    role: "Service",
    group: "app",
  };
}

/**
 * Convert a Docker Compose YAML file into a clean `.wp` diagram source.
 */
export function convertComposeToWirepulse(
  yamlText: string,
  options: ComposeConvertOptions = {}
): string {
  return convertComposeWithWarnings(yamlText, options).source;
}

/**
 * Same conversion as `convertComposeToWirepulse`, but also reports lossy lines.
 */
export function convertComposeWithWarnings(
  yamlText: string,
  options: ComposeConvertOptions = {}
): ImportResult {
  const warnings: ImportWarning[] = [];
  const services = parseDockerCompose(yamlText, warnings);
  if (services.length === 0) {
    throw new Error("No Docker Compose services found. Ensure the file contains a top-level `services:` block.");
  }

  const idMap = new Map<string, string>();
  const usedIds = new Set<string>();
  for (const svc of services) {
    let candidate = sanitizeId(svc.name);
    let idx = 2;
    while (usedIds.has(candidate)) {
      candidate = `${sanitizeId(svc.name)}_${idx++}`;
    }
    usedIds.add(candidate);
    idMap.set(svc.name, candidate);
  }

  const classified = services.map((svc) => ({
    svc,
    id: idMap.get(svc.name)!,
    meta: classifyService(svc),
  }));

  const hasEdge = classified.some((c) => c.meta.group === "edge");
  const hasApp = classified.some((c) => c.meta.group === "app");
  const hasData = classified.some((c) => c.meta.group === "data");

  const out: string[] = [
    `title: ${options.title || "Docker Compose Stack"}`,
    `subtitle: ${options.subtitle || "Auto-imported from compose.yaml via wirepulse"}`,
    `theme: ${options.theme || "auto"}`,
    `direction: LR`,
    `speed: normal`,
    ``,
  ];

  if (hasEdge) out.push(`group edge "Edge & Observability" color=cyan`);
  if (hasApp) out.push(`group app "Services" color=violet`);
  if (hasData) out.push(`group data "Data & Messaging" color=emerald`);
  out.push("");

  for (const { svc, id, meta } of classified) {
    const subParts: string[] = [];
    if (svc.image) {
      subParts.push(svc.image.split("/").pop() || svc.image);
    } else {
      subParts.push(meta.role);
    }
    const parts = [
      `node ${id} "${escapeQuote(svc.name)}"`,
      `sub="${escapeQuote(subParts[0])}"`,
      `icon=${meta.icon}`,
      `color=${meta.color}`,
      `group=${meta.group}`,
    ];
    const badges: string[] = [];
    if (svc.ports[0]) {
      const hostPort = extractHostPort(svc.ports[0]);
      if (hostPort) badges.push(`:${hostPort}`);
    }
    if (svc.volumes.length) badges.push(`${svc.volumes.length} vol`);
    if (svc.networks.length) badges.push(svc.networks.join(","));
    if (badges.length) parts.push(`badge="${escapeQuote(badges.join(" · "))}"`);
    if (meta.group === "edge" || meta.group === "app") {
      parts.push(`pulse=true`);
    }
    out.push(parts.join(" "));
  }

  out.push("");

  const edges: string[] = [];
  for (const { svc, id, meta } of classified) {
    for (const dep of svc.dependsOn) {
      const depId = idMap.get(dep);
      if (!depId) continue;
      const depEntry = classified.find((c) => c.id === depId);
      const optional = svc.optionalDependencies?.has(dep) ?? false;
      const condition = svc.dependencyLabels?.get(dep);
      const flow =
        optional || depEntry?.meta.icon === "bolt" ? "dash" : depEntry?.meta.icon === "queue" ? "pulse" : "packet";
      const label = optional
        ? (condition ? `${condition} (optional)` : "optional")
        : condition ??
          (depEntry?.meta.icon === "bolt" ? "cache" : depEntry?.meta.icon === "queue" ? "events" : "depends_on");
      edges.push(`${id} -> ${depId} "${label}" flow=${flow} color=${depEntry?.meta.color || meta.color}`);
    }
  }

  if (edges.length > 0) {
    out.push(...edges);
  }

  return { source: out.join("\n") + "\n", warnings };
}
