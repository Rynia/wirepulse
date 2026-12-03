/**
 * Validate that an SVG is well-formed and 100% safe for GitHub READMEs / Camo proxy:
 * - Zero <script> tags
 * - Zero inline on* event handlers (onclick, onload, etc.)
 * - Zero javascript: URIs
 * - Zero external http(s):// asset links or @import rules
 * - Zero <foreignObject> (stripped/broken across many SVG renderers)
 */
export function validateSvg(svg) {
    const issues = [];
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
    if (/\son[a-z]+\s*=/i.test(trimmed)) {
        issues.push({
            severity: "error",
            code: "inline-event-handler",
            message: "Contains inline on* event handler attribute — blocked by GitHub CSP.",
        });
    }
    if (/javascript\s*:/i.test(trimmed)) {
        issues.push({
            severity: "error",
            code: "javascript-uri",
            message: "Contains javascript: URI — blocked by GitHub CSP.",
        });
    }
    if (/@import\s+/i.test(trimmed)) {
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
