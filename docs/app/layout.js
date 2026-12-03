const NODE_W = 204;
const NODE_H = 76;
const GAP_X = 112;
const GAP_Y = 52;
const PAD_X = 48;
const PAD_TOP = 36;
const PAD_BOTTOM = 44;
const HEADER_H = 72;
const GROUP_PAD_X = 22;
const GROUP_PAD_TOP = 34;
const GROUP_PAD_BOTTOM = 20;
/**
 * Compute automatic topological columns (layers) and balanced rows
 * while respecting any explicit `col`/`row` or `x`/`y` coordinates on nodes.
 */
export function layoutDiagram(spec) {
    const hasHeader = Boolean(spec.title || spec.subtitle);
    const headerHeight = hasHeader ? HEADER_H : 0;
    if (spec.nodes.length === 0) {
        return {
            width: 680,
            height: 300,
            headerHeight,
            nodes: [],
            groups: [],
            edges: [],
        };
    }
    const nodeIds = spec.nodes.map((n) => n.id);
    const nodeById = new Map(spec.nodes.map((n) => [n.id, n]));
    // 1. Build adjacency for topological layering
    const outgoing = new Map();
    const incoming = new Map();
    const inDegree = new Map();
    for (const id of nodeIds) {
        outgoing.set(id, []);
        incoming.set(id, []);
        inDegree.set(id, 0);
    }
    for (const e of spec.edges) {
        if (e.from === e.to)
            continue;
        if (!nodeById.has(e.from) || !nodeById.has(e.to))
            continue;
        outgoing.get(e.from).push(e.to);
        incoming.get(e.to).push(e.from);
        inDegree.set(e.to, (inDegree.get(e.to) ?? 0) + 1);
    }
    // Kahn's algorithm with longest-path layer assignment (cycle-safe)
    const autoLayer = new Map();
    const queue = [];
    const tempIn = new Map(inDegree);
    for (const id of nodeIds) {
        if ((tempIn.get(id) ?? 0) === 0) {
            queue.push(id);
            autoLayer.set(id, 0);
        }
    }
    const visited = new Set();
    while (queue.length > 0) {
        const u = queue.shift();
        if (visited.has(u))
            continue;
        visited.add(u);
        const uLayer = autoLayer.get(u) ?? 0;
        for (const v of outgoing.get(u) ?? []) {
            const nextLayer = Math.max(autoLayer.get(v) ?? 0, uLayer + 1);
            autoLayer.set(v, nextLayer);
            const rem = (tempIn.get(v) ?? 1) - 1;
            tempIn.set(v, rem);
            if (rem === 0)
                queue.push(v);
        }
    }
    // Any remaining cycle nodes get placed cleanly
    for (const id of nodeIds) {
        if (!autoLayer.has(id)) {
            const parentLayers = (incoming.get(id) ?? [])
                .map((p) => autoLayer.get(p))
                .filter((l) => l !== undefined);
            autoLayer.set(id, parentLayers.length > 0 ? Math.max(...parentLayers) + 1 : 0);
        }
    }
    // 2. Assign final col & row (respecting explicit col/row)
    const isTB = spec.direction === "TB";
    const layerBuckets = new Map();
    for (const node of spec.nodes) {
        const layer = isTB
            ? (node.row ?? autoLayer.get(node.id) ?? 0)
            : (node.col ?? autoLayer.get(node.id) ?? 0);
        const bucket = layerBuckets.get(layer) ?? [];
        bucket.push(node);
        layerBuckets.set(layer, bucket);
    }
    const sortedLayers = [...layerBuckets.keys()].sort((a, b) => a - b);
    // Sort nodes within each layer using barycenter of upstream neighbors (reduces crossings)
    const assignedCross = new Map();
    for (const layer of sortedLayers) {
        const bucket = layerBuckets.get(layer);
        bucket.sort((a, b) => {
            const explicitA = isTB ? a.col : a.row;
            const explicitB = isTB ? b.col : b.row;
            if (explicitA !== undefined && explicitB !== undefined)
                return explicitA - explicitB;
            if (explicitA !== undefined)
                return -1;
            if (explicitB !== undefined)
                return 1;
            const avgA = averageParentPos(a.id, incoming, assignedCross);
            const avgB = averageParentPos(b.id, incoming, assignedCross);
            if (avgA !== avgB)
                return avgA - avgB;
            // Group siblings together
            if (a.group && b.group && a.group !== b.group) {
                return a.group.localeCompare(b.group);
            }
            return 0;
        });
        // Assign integer cross-axis positions avoiding collisions with explicit positions
        const used = new Set();
        for (const n of bucket) {
            const explicit = isTB ? n.col : n.row;
            if (explicit !== undefined) {
                used.add(explicit);
                assignedCross.set(n.id, explicit);
            }
        }
        let cursor = 0;
        for (const n of bucket) {
            if (assignedCross.has(n.id))
                continue;
            while (used.has(cursor))
                cursor++;
            used.add(cursor);
            assignedCross.set(n.id, cursor);
            cursor++;
        }
    }
    // Compute max cross count per layer so narrower layers are vertically centered nicely
    const layerMeta = new Map();
    let globalMaxSpan = 0;
    for (const layer of sortedLayers) {
        const bucket = layerBuckets.get(layer);
        const positions = bucket.map((n) => assignedCross.get(n.id) ?? 0);
        const minC = Math.min(...positions);
        const maxC = Math.max(...positions);
        layerMeta.set(layer, { minCross: minC, maxCross: maxC });
        globalMaxSpan = Math.max(globalMaxSpan, maxC - minC);
    }
    const hasGroups = spec.groups.length > 0;
    const extraTop = hasGroups ? GROUP_PAD_TOP : 0;
    const extraSide = hasGroups ? GROUP_PAD_X : 0;
    // 3. Calculate pixel coordinates
    const layoutNodes = [];
    const layoutNodeMap = new Map();
    for (const node of spec.nodes) {
        const layer = isTB
            ? (node.row ?? autoLayer.get(node.id) ?? 0)
            : (node.col ?? autoLayer.get(node.id) ?? 0);
        const cross = assignedCross.get(node.id) ?? 0;
        const meta = layerMeta.get(layer);
        const span = meta.maxCross - meta.minCross;
        // Center single/fewer nodes cleanly unless they have explicit grid placement
        const hasExplicitCross = isTB ? node.col !== undefined : node.row !== undefined;
        const centerOffset = hasExplicitCross ? 0 : (globalMaxSpan - span) / 2;
        const col = isTB ? cross : layer;
        const row = isTB ? layer : cross;
        const computedX = node.x ??
            PAD_X +
                extraSide +
                (isTB ? (cross - meta.minCross + centerOffset) : layer) * (NODE_W + GAP_X);
        const computedY = node.y ??
            PAD_TOP +
                headerHeight +
                extraTop +
                (isTB ? layer : (cross - meta.minCross + centerOffset)) * (NODE_H + GAP_Y);
        const ln = {
            node,
            col,
            row,
            x: Math.round(computedX),
            y: Math.round(computedY),
            width: NODE_W,
            height: NODE_H,
        };
        layoutNodes.push(ln);
        layoutNodeMap.set(node.id, ln);
    }
    // Normalize negative coordinates if user passed custom x/y or negative col/row
    const minX = Math.min(...layoutNodes.map((n) => n.x));
    const minY = Math.min(...layoutNodes.map((n) => n.y));
    const shiftX = minX < PAD_X + extraSide ? PAD_X + extraSide - minX : 0;
    const shiftY = minY < PAD_TOP + headerHeight + extraTop
        ? PAD_TOP + headerHeight + extraTop - minY
        : 0;
    if (shiftX !== 0 || shiftY !== 0) {
        for (const ln of layoutNodes) {
            ln.x = Math.round(ln.x + shiftX);
            ln.y = Math.round(ln.y + shiftY);
        }
    }
    // 4. Compute group bounding boxes
    const layoutGroups = [];
    for (const group of spec.groups) {
        const members = layoutNodes.filter((ln) => ln.node.group === group.id);
        if (members.length === 0)
            continue;
        const gx1 = Math.min(...members.map((m) => m.x)) - GROUP_PAD_X;
        const gy1 = Math.min(...members.map((m) => m.y)) - GROUP_PAD_TOP;
        const gx2 = Math.max(...members.map((m) => m.x + m.width)) + GROUP_PAD_X;
        const gy2 = Math.max(...members.map((m) => m.y + m.height)) + GROUP_PAD_BOTTOM;
        layoutGroups.push({
            group,
            x: Math.round(gx1),
            y: Math.round(gy1),
            width: Math.round(gx2 - gx1),
            height: Math.round(gy2 - gy1),
        });
    }
    // 5. Route edges with distributed anchor ports
    const outCounts = new Map();
    const inCounts = new Map();
    const outSeen = new Map();
    const inSeen = new Map();
    for (const e of spec.edges) {
        outCounts.set(e.from, (outCounts.get(e.from) ?? 0) + 1);
        inCounts.set(e.to, (inCounts.get(e.to) ?? 0) + 1);
    }
    const layoutEdges = [];
    for (const edge of spec.edges) {
        const src = layoutNodeMap.get(edge.from);
        const dst = layoutNodeMap.get(edge.to);
        if (!src || !dst)
            continue;
        const outIdx = outSeen.get(edge.from) ?? 0;
        outSeen.set(edge.from, outIdx + 1);
        const outTotal = outCounts.get(edge.from) ?? 1;
        const inIdx = inSeen.get(edge.to) ?? 0;
        inSeen.set(edge.to, inIdx + 1);
        const inTotal = inCounts.get(edge.to) ?? 1;
        const color = edge.color ?? src.node.color ?? "cyan";
        const routed = routeEdge(src, dst, outIdx, outTotal, inIdx, inTotal, edge.curve ?? "smooth");
        layoutEdges.push({
            edge,
            ...routed,
            color,
        });
    }
    // 6. Final canvas dimensions
    const maxRight = Math.max(...layoutNodes.map((n) => n.x + n.width), ...layoutGroups.map((g) => g.x + g.width), 560);
    const maxBottom = Math.max(...layoutNodes.map((n) => n.y + n.height), ...layoutGroups.map((g) => g.y + g.height), 240);
    return {
        width: Math.round(maxRight + PAD_X),
        height: Math.round(maxBottom + PAD_BOTTOM),
        headerHeight,
        nodes: layoutNodes,
        groups: layoutGroups,
        edges: layoutEdges,
    };
}
function averageParentPos(id, incoming, assignedCross) {
    const parents = incoming.get(id) ?? [];
    const vals = parents
        .map((p) => assignedCross.get(p))
        .filter((v) => v !== undefined);
    if (vals.length === 0)
        return 0;
    return vals.reduce((a, b) => a + b, 0) / vals.length;
}
function portOffset(index, total, span) {
    if (total <= 1)
        return 0;
    const maxOffset = Math.min(span * 0.28, (total - 1) * 11);
    return -maxOffset + (2 * maxOffset * index) / (total - 1);
}
function routeEdge(src, dst, outIdx, outTotal, inIdx, inTotal, curve) {
    const srcCx = src.x + src.width / 2;
    const srcCy = src.y + src.height / 2;
    const dstCx = dst.x + dst.width / 2;
    const dstCy = dst.y + dst.height / 2;
    const dx = dstCx - srcCx;
    const dy = dstCy - srcCy;
    // Choose primary exit/entry faces based on relative geometry
    const horizontal = Math.abs(dx) >= Math.abs(dy) * 0.75;
    let startX;
    let startY;
    let endX;
    let endY;
    if (horizontal) {
        const goingRight = dx >= 0;
        startX = goingRight ? src.x + src.width : src.x;
        startY = srcCy + portOffset(outIdx, outTotal, src.height);
        endX = goingRight ? dst.x : dst.x + dst.width;
        endY = dstCy + portOffset(inIdx, inTotal, dst.height);
    }
    else {
        const goingDown = dy >= 0;
        startX = srcCx + portOffset(outIdx, outTotal, src.width);
        startY = goingDown ? src.y + src.height : src.y;
        endX = dstCx + portOffset(inIdx, inTotal, dst.width);
        endY = goingDown ? dst.y : dst.y + dst.height;
    }
    startX = Math.round(startX);
    startY = Math.round(startY);
    endX = Math.round(endX);
    endY = Math.round(endY);
    if (curve === "straight") {
        return {
            pathD: `M ${startX} ${startY} L ${endX} ${endY}`,
            reversePathD: `M ${endX} ${endY} L ${startX} ${startY}`,
            labelX: Math.round((startX + endX) / 2),
            labelY: Math.round((startY + endY) / 2 - 8),
            startX,
            startY,
            endX,
            endY,
        };
    }
    if (curve === "ortho") {
        const midX = Math.round((startX + endX) / 2);
        const midY = Math.round((startY + endY) / 2);
        if (horizontal) {
            return {
                pathD: `M ${startX} ${startY} L ${midX} ${startY} L ${midX} ${endY} L ${endX} ${endY}`,
                reversePathD: `M ${endX} ${endY} L ${midX} ${endY} L ${midX} ${startY} L ${startX} ${startY}`,
                labelX: midX,
                labelY: midY - 6,
                startX,
                startY,
                endX,
                endY,
            };
        }
        return {
            pathD: `M ${startX} ${startY} L ${startX} ${midY} L ${endX} ${midY} L ${endX} ${endY}`,
            reversePathD: `M ${endX} ${endY} L ${endX} ${midY} L ${startX} ${midY} L ${startX} ${startY}`,
            labelX: midX,
            labelY: midY - 8,
            startX,
            startY,
            endX,
            endY,
        };
    }
    // Smooth cubic Bezier curve
    if (horizontal) {
        const dist = Math.max(36, Math.abs(endX - startX) * 0.46);
        const dir = endX >= startX ? 1 : -1;
        const c1x = Math.round(startX + dir * dist);
        const c1y = startY;
        const c2x = Math.round(endX - dir * dist);
        const c2y = endY;
        // Cubic Bezier midpoint at t=0.5
        const labelX = Math.round(0.125 * startX + 0.375 * c1x + 0.375 * c2x + 0.125 * endX);
        const labelY = Math.round(0.125 * startY + 0.375 * c1y + 0.375 * c2y + 0.125 * endY);
        return {
            pathD: `M ${startX} ${startY} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${endX} ${endY}`,
            reversePathD: `M ${endX} ${endY} C ${c2x} ${c2y}, ${c1x} ${c1y}, ${startX} ${startY}`,
            labelX,
            labelY,
            startX,
            startY,
            endX,
            endY,
        };
    }
    else {
        const dist = Math.max(32, Math.abs(endY - startY) * 0.46);
        const dir = endY >= startY ? 1 : -1;
        const c1x = startX;
        const c1y = Math.round(startY + dir * dist);
        const c2x = endX;
        const c2y = Math.round(endY - dir * dist);
        const labelX = Math.round(0.125 * startX + 0.375 * c1x + 0.375 * c2x + 0.125 * endX);
        const labelY = Math.round(0.125 * startY + 0.375 * c1y + 0.375 * c2y + 0.125 * endY);
        return {
            pathD: `M ${startX} ${startY} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${endX} ${endY}`,
            reversePathD: `M ${endX} ${endY} C ${c2x} ${c2y}, ${c1x} ${c1y}, ${startX} ${startY}`,
            labelX,
            labelY,
            startX,
            startY,
            endX,
            endY,
        };
    }
}
