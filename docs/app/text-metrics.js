/**
 * Dependency-free text measurement for node sizing. Widths are estimates in em
 * units per grapheme cluster, using the same rules in Node and in the browser.
 */
export const MIN_NODE_W = 204;
export const MAX_NODE_W = 280;
export const NODE_H_1 = 76;
export const NODE_H_2 = 93;
export const NODE_TEXT_X = 64;
export const NODE_PAD_R = 16;
export const NODE_PULSE_PAD = 12;
export const TITLE_PX = 13.5;
export const SUB_PX = 11;
const NARROW = new Set(Array.from("iljtfIı!.,:;'|"));
const WIDE = new Set(Array.from("mwMW@%"));
const PUNCT = new Set(Array.from("-_/·"));
const BREAK_AFTER = new Set(Array.from(" -_/.:"));
const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const PRINTABLE_ASCII = /^[ -~]*$/;
function* graphemes(text) {
    // Printable ASCII already iterates one cluster at a time.
    if (PRINTABLE_ASCII.test(text)) {
        yield* text;
        return;
    }
    for (const { segment } of segmenter.segment(text))
        yield segment;
}
function trimLabel(text, endOnly = false) {
    const trimmed = endOnly ? text.trimEnd() : text.trim();
    if (trimmed === text || PRINTABLE_ASCII.test(text))
        return trimmed;
    // Whitespace can be part of a visible cluster, e.g. a space with an accent.
    const parts = Array.from(graphemes(text));
    let start = 0;
    let end = parts.length;
    while (!endOnly && start < end && !parts[start].trim())
        start++;
    while (end > start && !parts[end - 1].trim())
        end--;
    return parts.slice(start, end).join("");
}
function clusterEm(cluster) {
    // Emoji presentation sequences and keycaps occupy a full cell even
    // when their base (e.g. a heart or a digit) would normally be narrower.
    if (/\p{Emoji_Presentation}|\p{Emoji}\uFE0F|[#*0-9]\u20E3/u.test(cluster))
        return 1;
    const ch = cluster.normalize("NFC").match(/[^\p{Mark}\u200C\u200D]/u)?.[0];
    if (!ch)
        return 0;
    if (ch.codePointAt(0) >= 0x2e80)
        return 1;
    if (NARROW.has(ch))
        return 0.3;
    if (ch === " ")
        return 0.28;
    if (WIDE.has(ch))
        return 0.85;
    if (PUNCT.has(ch))
        return 0.4;
    if (ch >= "0" && ch <= "9")
        return 0.56;
    if (ch !== ch.toLowerCase())
        return 0.66;
    return 0.53;
}
export function estimateTextWidth(text, fontPx, bold = false) {
    let em = 0;
    for (const ch of graphemes(text))
        em += clusterEm(ch);
    return Math.ceil(em * fontPx * (bold ? 1.06 : 1));
}
export function truncateToWidth(text, maxPx, fontPx, bold = false) {
    const scale = fontPx * (bold ? 1.06 : 1);
    const ellipsisEm = clusterEm("…");
    let em = 0;
    let end = 0;
    for (const cluster of graphemes(text)) {
        em += clusterEm(cluster);
        if (Math.ceil(em * scale) > maxPx) {
            if (Math.ceil(ellipsisEm * scale) > maxPx)
                return "";
            return trimLabel(text.slice(0, end), true) + "…";
        }
        if (Math.ceil((em + ellipsisEm) * scale) <= maxPx)
            end += cluster.length;
    }
    return text;
}
export function wrapLabel(text, maxPx, fontPx, bold = false, maxLines = 2) {
    const fits = (s) => estimateTextWidth(trimLabel(s), fontPx, bold) <= maxPx;
    // Split after each break character so the separator stays on the upper line
    const segments = [];
    let segment = "";
    for (const ch of graphemes(text)) {
        segment += ch;
        if (BREAK_AFTER.has(ch)) {
            segments.push(segment);
            segment = "";
        }
    }
    if (segment)
        segments.push(segment);
    // Lines keep their trailing spaces until the end so overflow can be rejoined
    const lines = [];
    let line = "";
    const flush = () => {
        if (trimLabel(line))
            lines.push(line);
        line = "";
    };
    for (const seg of segments) {
        if (fits(line + seg)) {
            line += seg;
            continue;
        }
        flush();
        if (fits(seg)) {
            line = seg;
            continue;
        }
        for (const ch of graphemes(seg)) {
            if (line && !fits(line + ch))
                flush();
            line += ch;
        }
    }
    flush();
    if (lines.length === 0)
        return [""];
    if (lines.length > maxLines) {
        const rest = trimLabel(lines.slice(maxLines - 1).join(""));
        lines.splice(maxLines - 1, lines.length, truncateToWidth(rest, maxPx, fontPx, bold));
    }
    return lines.map((l) => trimLabel(l));
}
export function measureNode(node) {
    const padR = NODE_PAD_R + (node.pulse ? NODE_PULSE_PAD : 0);
    const titleW = estimateTextWidth(node.label, TITLE_PX, true);
    const subW = node.sublabel ? estimateTextWidth(node.sublabel, SUB_PX, false) : 0;
    const need = NODE_TEXT_X + Math.max(titleW, subW) + padR;
    let width = Math.min(MAX_NODE_W, Math.max(MIN_NODE_W, need));
    let avail = width - NODE_TEXT_X - padR;
    let titleLines = [node.label];
    let height = NODE_H_1;
    if (titleW > avail) {
        width = MAX_NODE_W;
        avail = MAX_NODE_W - NODE_TEXT_X - padR;
        titleLines = wrapLabel(node.label, avail, TITLE_PX, true, 2);
        height = titleLines.length > 1 ? NODE_H_2 : NODE_H_1;
    }
    const subLine = node.sublabel
        ? truncateToWidth(node.sublabel, avail, SUB_PX, false)
        : undefined;
    return { width, height, titleLines, subLine };
}
