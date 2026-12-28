import { convertMermaidToWirepulse, isMermaidSource } from "./mermaid.js";
import { describeMotion } from "./motion/index.js";
import { parseDiagram } from "./parser.js";
import { renderSvg } from "./renderer.js";
import type { ParseError, RenderOptions, ValidationResult } from "./types.js";
import { validateSvg } from "./validator.js";

export const VERSION = "0.7.0";

const SOURCE_MARKER_PREFIX = "<!-- wirepulse:source:base64 ";
const SOURCE_MARKER_REGEX = /<!--\s*wirepulse:source:base64\s+([A-Za-z0-9+/=]+)\s*-->/;

/**
 * Embed the original `.wp` DSL source inside an SVG comment (100% GitHub CSP-safe)
 * so any exported SVG remains self-contained and re-editable ("zero diagram rot").
 */
export function embedSourceInSvg(svg: string, source: string): string {
  const encoded = Buffer.from(source, "utf8").toString("base64");
  const comment = `${SOURCE_MARKER_PREFIX}${encoded} -->`;
  if (svg.includes("</svg>")) {
    return svg.replace("</svg>", `${comment}\n</svg>`);
  }
  return `${svg}\n${comment}`;
}

/**
 * Extract the embedded `.wp` DSL source from a self-contained wirepulse SVG.
 */
export function extractSourceFromSvg(svg: string): string | null {
  const match = svg.match(SOURCE_MARKER_REGEX);
  if (!match?.[1]) return null;
  try {
    return Buffer.from(match[1], "base64").toString("utf8");
  } catch {
    return null;
  }
}

export interface CompileResult {
  svg: string;
  errors: ParseError[];
  validation: ValidationResult;
  /** Motion limits the diagram ran into, e.g. a fallback to a static SVG. */
  warnings: string[];
}

/**
 * Convenience one-shot helper: parse `.wp` DSL, JSON, or Mermaid flowchart,
 * render a pure zero-JS animated SVG, and validate GitHub README CSP compliance.
 */
export function compileDiagram(
  source: string,
  options: RenderOptions = {}
): CompileResult {
  const normalized = isMermaidSource(source)
    ? convertMermaidToWirepulse(source)
    : source;
  const { spec, errors } = parseDiagram(normalized);
  const svg = embedSourceInSvg(renderSvg(spec, options), normalized);
  const validation = validateSvg(svg);
  const warnings = describeMotion(spec, options.speedMultiplier).warnings.map((w) => w.message);
  return { svg, errors, validation, warnings };
}

export * from "./types.js";
export { ICONS, ICON_NAMES, getIconMarkup } from "./icons.js";
export { THEMES, THEME_NAMES, ACCENTS, ACCENT_NAMES, buildThemeCss } from "./themes.js";
export { parseDiagram, updateMotionInSource, updateNodeGridInSource } from "./parser.js";
export type { MotionDirective } from "./parser.js";
export { describeMotion } from "./motion/index.js";
export type { MotionInfo, MotionWarning } from "./motion/index.js";
export {
  convertMermaidToWirepulse,
  convertMermaidWithWarnings,
  isMermaidSource,
} from "./mermaid.js";
export {
  convertComposeToWirepulse,
  convertComposeWithWarnings,
  isDockerComposeSource,
  parseDockerCompose,
} from "./compose.js";
export {
  analyzeGitHubRepo,
  generateWirepulseFromSnapshot,
  parseGitHubRepoRef,
} from "./repo-analyzer.js";
export type { RepoGenerateOptions, RepoPreset } from "./repo-analyzer.js";
export {
  collectWorkspacePackages,
  describeWorkspaceSource,
  discoverWorkspaceDirs,
  matchWorkspaceGlob,
  parsePnpmWorkspaceYaml,
  resolveWorkspaceGlobs,
} from "./workspaces.js";
export type { WorkspacePackage } from "./workspaces.js";
export { layoutDiagram } from "./layout.js";
export { renderSvg } from "./renderer.js";
export { validateSvg } from "./validator.js";
export { TEMPLATES, getTemplateById } from "./templates.js";
export { startStudioServer } from "./studio.js";
export { buildStudioHtml } from "./studio-html.js";
export { startMcpServer, handleMcpRequest } from "./mcp.js";

export { parseProfileConfig, generateProfileCards, buildProfileReadme } from "./profile.js";
export type { ProfileConfig, ProfileCard, ProfileTheme } from "./profile.js";
