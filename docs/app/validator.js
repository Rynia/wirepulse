/** Elements whose character data is plain text, never markup, attributes, or CSS. */
const INERT_TEXT_ELEMENTS = new Set(["text", "tspan", "title"]);
/** A start, end or self-closing tag; quoted attribute values may contain ">". */
const TAG_RE = /<(?:"[^"]*"|'[^']*'|[^'">])*>/y;
/** Captures the closing-slash flag and the local name (namespace prefix dropped). */
const TAG_NAME_RE = /^<(\/?)\s*(?:[A-Za-z_][\w.-]*:)?([A-Za-z_][\w.-]*)/;
/**
 * One attribute (name, '=' and its value) inside a tag. Matching attribute by
 * attribute keeps a quote inside one value from being read as the start of another.
 */
const ATTRIBUTE_RE = /([^\s=/>"']+)(\s*=\s*)("[^"]*"|'[^']*'|[^\s"'>]+)/g;
/** Replacement for ATTRIBUTE_RE: empty an aria-label value, keep every other attribute. */
function blankAriaLabel(attr, name, eq) {
    return name.toLowerCase() === "aria-label" ? `${name}${eq}""` : attr;
}
/**
 * Return the SVG with character data inside <text>, <tspan> and <title> removed.
 * Tags (and therefore all attributes), comments and processing instructions are
 * kept intact so the attribute and text-based checks still see them. CDATA is
 * character data. Text is never removed when any ancestor is a <style> element,
 * whatever its namespace prefix, because that content is CSS.
 * If the markup is malformed or uses constructs this scanner does not model
 * (such as a DOCTYPE), the rest of the input is kept unchanged so no hazard is hidden.
 * When `blankLabels` is set, the value of each aria-label attribute is also emptied
 * (per attribute, inside its own tag), because it holds the diagram title, which is plain text.
 */
function stripInertText(svg, blankLabels = false) {
    const stack = [];
    let out = "";
    const emitData = (data) => {
        const inStyle = stack.includes("style");
        const inert = !inStyle && stack.some((n) => INERT_TEXT_ELEMENTS.has(n));
        if (!inert)
            out += data;
    };
    let i = 0;
    while (i < svg.length) {
        const lt = svg.indexOf("<", i);
        if (lt === -1) {
            emitData(svg.slice(i));
            break;
        }
        if (lt > i)
            emitData(svg.slice(i, lt));
        if (svg.startsWith("<!--", lt)) {
            const end = svg.indexOf("-->", lt + 4);
            if (end === -1) {
                out += svg.slice(lt);
                break;
            }
            out += svg.slice(lt, end + 3);
            i = end + 3;
            continue;
        }
        if (svg.startsWith("<![CDATA[", lt)) {
            const end = svg.indexOf("]]>", lt + 9);
            if (end === -1) {
                out += svg.slice(lt);
                break;
            }
            emitData(svg.slice(lt, end + 3));
            i = end + 3;
            continue;
        }
        if (svg.startsWith("<?", lt)) {
            const end = svg.indexOf("?>", lt + 2);
            if (end === -1) {
                out += svg.slice(lt);
                break;
            }
            out += svg.slice(lt, end + 2);
            i = end + 2;
            continue;
        }
        // Other declarations (DOCTYPE and similar) are not modelled: keep the rest as-is.
        TAG_RE.lastIndex = lt;
        const m = svg.startsWith("<!", lt) ? null : TAG_RE.exec(svg);
        if (!m) {
            out += svg.slice(lt);
            break;
        }
        const tag = m[0];
        out += blankLabels ? tag.replace(ATTRIBUTE_RE, blankAriaLabel) : tag;
        i = lt + tag.length;
        const nm = TAG_NAME_RE.exec(tag);
        if (!nm)
            continue;
        const name = nm[2].toLowerCase();
        if (nm[1]) {
            const idx = stack.lastIndexOf(name);
            if (idx !== -1)
                stack.length = idx;
        }
        else if (!/\/\s*>$/.test(tag)) {
            stack.push(name);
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
    // Plain text inside <text>/<tspan>/<title> is inert, so text-based checks skip it.
    const markup = stripInertText(trimmed);
    // The diagram title is copied into aria-label. Its value is plain text, so the
    // event-handler and javascript: checks run on markup with only aria-label values
    // emptied. The quote before an attribute name counts as a boundary, so
    // `x="1"onclick=` (no XML whitespace) is still detected.
    const markupNoLabels = stripInertText(trimmed, true);
    if (/[\s"']on[a-z]+\s*=/i.test(markupNoLabels)) {
        issues.push({
            severity: "error",
            code: "inline-event-handler",
            message: "Contains inline on* event handler attribute — blocked by GitHub CSP.",
        });
    }
    if (/javascript\s*:/i.test(markupNoLabels)) {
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
