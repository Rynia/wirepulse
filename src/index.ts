import { parseDiagram } from "./parser.js";
import { renderSvg } from "./renderer.js";
import type { ParseError, RenderOptions, ValidationResult } from "./types.js";
import { validateSvg } from "./validator.js";

export const VERSION = "0.1.0";

export interface CompileResult {
  svg: string;
  errors: ParseError[];
  validation: ValidationResult;
}

/**
 * Convenience one-shot helper: parse `.wp` DSL (or JSON), render a pure zero-JS
 * animated SVG, and validate GitHub README CSP compliance.
 */
export function compileDiagram(
  source: string,
  options: RenderOptions = {}
): CompileResult {
  const { spec, errors } = parseDiagram(source);
  const svg = renderSvg(spec, options);
  const validation = validateSvg(svg);
  return { svg, errors, validation };
}

export * from "./types.js";
export { ICONS, ICON_NAMES, getIconMarkup } from "./icons.js";
export { THEMES, THEME_NAMES, ACCENTS, ACCENT_NAMES, buildThemeCss } from "./themes.js";
export { parseDiagram, updateNodeGridInSource } from "./parser.js";
export { layoutDiagram } from "./layout.js";
export { renderSvg } from "./renderer.js";
export { validateSvg } from "./validator.js";
export { TEMPLATES, getTemplateById } from "./templates.js";
export { startStudioServer } from "./studio.js";
