import { estimateTextWidth, measureNode } from "./text-metrics.js";
const HEADER_H = 72;
const PAD_X = 36;
const PAD_TOP = 32;
const PAD_BOTTOM = 27;
const ROW_H = 60;
const LOOP_H = 24;
function messageLabelWidth(edge) {
    if (!edge.label)
        return 0;
    // Match the renderer’s pill width, while also allowing for wide glyphs.
    return Math.max(44, Math.ceil(Math.max(edge.label.length * 6.4, estimateTextWidth(edge.label, 10))) + 16);
}
function loopWidth(edge) {
    return Math.max(72, messageLabelWidth(edge) + 24);
}
/**
 * Sequence diagrams follow actor declaration order horizontally and message
 * declaration order vertically. Manual grid placement and groups are specific
 * to architecture diagrams and deliberately do not affect sequence geometry.
 */
export function layoutSequence(spec) {
    const headerHeight = spec.title || spec.subtitle ? HEADER_H : 0;
    const headerWidth = Math.max(360, estimateTextWidth(spec.title ?? "", 18, true) + 140, estimateTextWidth(spec.subtitle ?? "", 12.5) + 140);
    if (spec.nodes.length === 0) {
        return { width: Math.max(420, headerWidth), height: 220, headerHeight, nodes: [], edges: [], groups: [], lifelines: [] };
    }
    const sizes = spec.nodes.map(measureNode);
    // Reserve the full actor card (including a badge protruding to the left).
    const actorExtent = spec.nodes.reduce((max, node, index) => {
        const half = sizes[index].width / 2;
        const badgeWidth = node.badge ? Math.max(38, Math.ceil(node.badge.length * 6.2) + 14) : 0;
        return Math.max(max, Math.ceil(half), Math.ceil(badgeWidth + 12 - half));
    }, 0);
    const spacing = spec.edges.reduce((max, edge) => Math.max(max, edge.from === edge.to ? loopWidth(edge) + 32 : messageLabelWidth(edge) + 32), actorExtent * 2 + 72);
    const lastActor = spec.nodes[spec.nodes.length - 1].id;
    const rightExtent = spec.edges.reduce((max, edge) => (edge.from === lastActor && edge.to === lastActor ? Math.max(max, loopWidth(edge)) : max), actorExtent);
    const contentWidth = PAD_X * 2 + actorExtent + (spec.nodes.length - 1) * spacing + rightExtent;
    const width = Math.max(contentWidth, headerWidth);
    const firstCenter = PAD_X + actorExtent + Math.floor((width - contentWidth) / 2);
    const actorY = headerHeight + PAD_TOP;
    const nodes = spec.nodes.map((node, col) => ({
        node,
        col,
        row: 0,
        x: firstCenter + col * spacing - sizes[col].width / 2,
        y: actorY,
        ...sizes[col],
    }));
    const byId = new Map(nodes.map(node => [node.node.id, node]));
    const actorBottom = nodes.reduce((max, node) => Math.max(max, node.y + node.height), actorY);
    let nextY = actorBottom + 42;
    let lastY = actorBottom + 60;
    const edges = [];
    for (const edge of spec.edges) {
        const from = byId.get(edge.from);
        const to = byId.get(edge.to);
        if (!from || !to)
            continue;
        const startX = from.x + from.width / 2;
        const endX = to.x + to.width / 2;
        const startY = nextY;
        const self = from === to;
        const endY = self ? startY + LOOP_H : startY;
        const loopX = startX + loopWidth(edge);
        const pathD = self
            ? `M ${startX} ${startY} H ${loopX} V ${endY} H ${startX}`
            : `M ${startX} ${startY} H ${endX}`;
        const reversePathD = self
            ? `M ${startX} ${endY} H ${loopX} V ${startY} H ${startX}`
            : `M ${endX} ${endY} H ${startX}`;
        edges.push({
            edge, pathD, reversePathD, startX, startY, endX, endY,
            labelX: self ? (startX + loopX) / 2 : (startX + endX) / 2,
            labelY: startY - 15,
            labelWidth: messageLabelWidth(edge),
            color: edge.color ?? from.node.color,
        });
        nextY += ROW_H;
        lastY = endY;
    }
    const lifelineEnd = lastY + 36;
    return {
        width, height: lifelineEnd + PAD_BOTTOM, headerHeight, nodes, edges, groups: [],
        lifelines: nodes.map(node => ({
            actorId: node.node.id,
            x: node.x + node.width / 2,
            startY: node.y + node.height,
            endY: lifelineEnd,
        })),
    };
}
