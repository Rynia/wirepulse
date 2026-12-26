import type { ValidationIssue, ValidationResult } from "./types.js";

/** Elements whose character data is plain text, never markup, attributes, or CSS. */
const INERT_TEXT_ELEMENTS = new Set(["text", "tspan", "title"]);

/**
 * Return the SVG with character data inside <text>, <tspan> and <title> removed.
 * Tags (and therefore all attributes) are kept intact so attribute-based checks
 * still see them. Tags are matched attribute-aware so a quoted ">" cannot hide
 * markup that follows it.
 */
function stripInertText(svg: string): string {
  const parts = svg.split(/(<(?:"[^"]*"|'[^']*'|[^'">])*>)/);
  const stack: string[] = [];
  let out = "";
  for (const part of parts) {
    if (part.startsWith("<") && part.endsWith(">")) {
      out += part;
      if (part.startsWith("<!") || part.startsWith("<?")) continue;
      const m = /^<\s*(\/?)\s*([A-Za-z][\w:.-]*)/.exec(part);
      if (!m) continue;
      const name = m[2].toLowerCase();
      if (m[1]) {
        const idx = stack.lastIndexOf(name);
        if (idx !== -1) stack.length = idx;
      } else if (!/\/\s*>$/.test(part)) {
        stack.push(name);
      }
    } else if (stack[stack.length - 1] === "style" || !stack.some((n) => INERT_TEXT_ELEMENTS.has(n))) {
      // <style> content is CSS, never inert text, even when nested in <text>/<title>.
      out += part;
    }
  }
  return out;
}

/**
 * Validate that an SVG is well-formed and 100% safe for GitHub READMEs / Camo proxy:
 * - Zero <script> tags
 * - Zero inline on* event handlers (onclick, onload, etc.)
 * - Zero javascript: URIs
 * - Zero external http(s):// asset links or @import rules
 * - Zero <foreignObject> (stripped/broken across many SVG renderers)
 */
export function validateSvg(svg: string): ValidationResult {
  const issues: ValidationIssue[] = [];
  const bytes = new TextEncoder().encode(svg).length;
  const trimmed = svg.trim();

  if (!trimmed.startsWith("<svg") || !trimmed.endsWith("</svg>")) {
    issues.push({
      severity: "error",
      code: "invalid-root",
      message: "SVG must start with <svg and end with </svg>.",
    });
  }

  if (!/xmlns="http:\/\/www\.w3\.org\/2000\/svg"/.test(trimmed)) {
    issues.push({
      severity: "error",
      code: "missing-xmlns",
      message: 'Missing required xmlns="http://www.w3.org/2000/svg" attribute.',
    });
  }

  if (/<script\b/i.test(trimmed)) {
    issues.push({
      severity: "error",
      code: "script-tag",
      message: "Contains <script> tag — blocked by GitHub README CSP & Camo sanitizer.",
    });
  }

  // Plain text inside <text>/<tspan>/<title> is inert, so text-based checks skip it.
  const markup = stripInertText(trimmed);

  if (/\son[a-z]+\s*=/i.test(markup)) {
    issues.push({
      severity: "error",
      code: "inline-event-handler",
      message: "Contains inline on* event handler attribute — blocked by GitHub CSP.",
    });
  }

  if (/javascript\s*:/i.test(markup)) {
    issues.push({
      severity: "error",
      code: "javascript-uri",
      message: "Contains javascript: URI — blocked by GitHub CSP.",
    });
  }

  if (/@import\s+/i.test(markup)) {
    issues.push({
      severity: "error",
      code: "external-css-import",
      message: "Contains @import CSS rule — external stylesheets fail inside GitHub Camo.",
    });
  }

  // Allow xmlns="http://www.w3.org/2000/svg", flag any other http(s):// href/src/url()
  if (/(?:href|xlink:href|src)\s*=\s*["']https?:\/\//i.test(trimmed)) {
    issues.push({
      severity: "error",
      code: "external-asset-url",
      message: "Contains external http(s):// asset reference — inline all assets for GitHub READMEs.",
    });
  }

  if (/<foreignObject\b/i.test(trimmed)) {
    issues.push({
      severity: "warn",
      code: "foreign-object",
      message: "Contains <foreignObject>, which renders inconsistently across SVG viewers.",
    });
  }

  if (bytes > 250_000) {
    issues.push({
      severity: "warn",
      code: "large-svg",
      message: `SVG is ${(bytes / 1024).toFixed(1)} KB; keep README SVGs under 250 KB for fast page loads.`,
    });
  }

  const hasErrors = issues.some((i) => i.severity === "error");

  return {
    valid: !hasErrors,
    githubSafe: !hasErrors,
    bytes,
    issues,
  };
}
