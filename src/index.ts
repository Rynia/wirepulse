import { convertMermaidToWirepulse, isMermaidSource } from "./mermaid.js";
import { parseDiagram } from "./parser.js";
import { renderSvg } from "./renderer.js";
import type { ParseError, RenderOptions, ValidationResult } from "./types.js";
import { validateSvg } from "./validator.js";

export const VERSION = "0.3.0";

export interface CompileResult {
  svg: string;
  errors: ParseError[];
  validation: ValidationResult;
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
  const svg = renderSvg(spec, options);
  const validation = validateSvg(svg);
  return { svg, errors, validation };
}

export * from "./types.js";
export { ICONS, ICON_NAMES, getIconMarkup } from "./icons.js";
export { THEMES, THEME_NAMES, ACCENTS, ACCENT_NAMES, buildThemeCss } from "./themes.js";
export { parseDiagram, updateNodeGridInSource } from "./parser.js";
export { convertMermaidToWirepulse, isMermaidSource } from "./mermaid.js";
export {
  analyzeGitHubRepo,
  generateWirepulseFromSnapshot,
  parseGitHubRepoRef,
} from "./repo-analyzer.js";
export { layoutDiagram } from "./layout.js";
export { renderSvg } from "./renderer.js";
export { validateSvg } from "./validator.js";
export { TEMPLATES, getTemplateById } from "./templates.js";
export { startStudioServer } from "./studio.js";
export { buildStudioHtml } from "./studio-html.js";
