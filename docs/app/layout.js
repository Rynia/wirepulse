import { MIN_NODE_W, NODE_H_1, measureNode } from "./text-metrics.js";
import { layoutSequence } from "./sequence-layout.js";
const GAP_X = 112;
const GAP_Y = 52;
const LABEL_HEIGHT = 20;
const LABEL_GAP = 2;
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
    if (spec.mode === "sequence")
        return layoutSequence(spec);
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
            stepX: MIN_NODE_W + GAP_X,
            stepY: NODE_H_1 + GAP_Y,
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
    const layers = new Map();
    for (const node of spec.nodes) {
        const layer = isTB
            ? (node.row ?? autoLayer.get(node.id) ?? 0)
            : (node.col ?? autoLayer.get(node.id) ?? 0);
        layers.set(node.id, layer);
        const bucket = layerBuckets.get(layer) ?? [];
        bucket.push(node);
        layerBuckets.set(layer, bucket);
    }
    const sortedLayers = [...layerBuckets.keys()].sort((a, b) => a - b);
    // Sort nodes within each layer using barycenter of upstream neighbors (reduces crossings)
    const assignedCross = new Map();
    const movableBlocks = [];
    const original = new Map();
    for (const layer of sortedLayers) {
        const bucket = layerBuckets.get(layer);
        const initialOrder = bucket.slice();
        bucket.sort((a, b) => {
            const explicitA = isTB ? a.col : a.row;
            const explicitB = isTB ? b.col : b.row;
            if (explicitA !== undefined && explicitB !== undefined)
                return explicitA - explicitB;
            if (explicitA !== undefined)
                return -1;
            if (explicitB !== undefined)
                return 1;
            const avgA = averageNeighborPos(a.id, incoming, assignedCross);
            const avgB = averageNeighborPos(b.id, incoming, assignedCross);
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
                original.set(n.id, explicit);
            }
        }
        // Preserve the forward pass's group slots across layers. Even moving a
        // whole group in one layer can stretch its box over nodes in another.
        const byGroup = new Map();
        let cursor = 0;
        for (const n of bucket) {
            if (assignedCross.has(n.id))
                continue;
            while (used.has(cursor))
                cursor++;
            const block = byGroup.get(n.group) ?? { nodes: [], slots: [] };
            block.slots.push(cursor);
            byGroup.set(n.group, block);
            assignedCross.set(n.id, cursor);
            cursor++;
        }
        // Score input order within the same slots, leaving explicit positions fixed.
        for (const node of initialOrder) {
            if (original.has(node.id))
                continue;
            const block = byGroup.get(node.group);
            original.set(node.id, block.slots[block.nodes.length]);
            block.nodes.push(node);
        }
        for (const block of byGroup.values()) {
            if (block.nodes.length > 1)
                movableBlocks.push(block);
        }
    }
    const bestCross = minimizeCrossings(spec, layers, movableBlocks, incoming, outgoing, original, assignedCross);
    // Compute max cross count per layer so narrower layers are vertically centered nicely
    const layerMeta = new Map();
    let globalMaxSpan = 0;
    for (const layer of sortedLayers) {
        const bucket = layerBuckets.get(layer);
        const positions = bucket.map((n) => bestCross.get(n.id) ?? 0);
        const minC = Math.min(...positions);
        const maxC = Math.max(...positions);
        layerMeta.set(layer, { minCross: minC, maxCross: maxC });
        globalMaxSpan = Math.max(globalMaxSpan, maxC - minC);
    }
    const hasGroups = spec.groups.length > 0;
    const extraTop = hasGroups ? GROUP_PAD_TOP : 0;
    const extraSide = hasGroups ? GROUP_PAD_X : 0;
    // 3. Calculate pixel coordinates
    const sizes = new Map(spec.nodes.map((n) => [n.id, measureNode(n)]));
    // Main axis: each layer is as wide (LR) or tall (TB) as its largest node
    const defaultLayerSize = isTB ? NODE_H_1 : MIN_NODE_W;
    const reciprocalEdges = findReciprocalEdges(spec.edges);
    // A label centered in the horizontal gap must remain between the two
    // cards, even when a reciprocal lane's orthogonal bend is offset.
    const horizontalGap = [...reciprocalEdges].reduce((gap, edge) => Math.max(gap, edgeLabelHalfWidth(edge) * 2 + 32), GAP_X);
    const verticalGap = reciprocalLabelVerticalGap(reciprocalEdges);
    const mainGap = isTB ? verticalGap : horizontalGap;
    const layerSizes = new Map();
    for (const layer of sortedLayers) {
        const extents = layerBuckets
            .get(layer)
            .map((n) => (isTB ? sizes.get(n.id).height : sizes.get(n.id).width));
        layerSizes.set(layer, Math.max(...extents));
    }
    // Cumulative offset relative to layer 0; empty layers keep the default size
    const layerOffset = (layer) => {
        let offset = layer * (defaultLayerSize + mainGap);
        for (const [other, size] of layerSizes) {
            if (other >= 0 && other < layer)
                offset += size - defaultLayerSize;
            if (other < 0 && other >= layer)
                offset -= size - defaultLayerSize;
        }
        return offset;
    };
    // Cross axis: uniform slot so rows (LR) or columns (TB) stay aligned
    const defaultCrossSize = isTB ? MIN_NODE_W : NODE_H_1;
    const slotSize = sizes.size
        ? Math.max(...[...sizes.values()].map((s) => (isTB ? s.width : s.height)))
        : defaultCrossSize;
    const { loopDepths, loopClearance } = planSelfLoops(spec.edges, isTB);
    const crossStep = slotSize + Math.max(isTB ? horizontalGap : verticalGap, loopClearance);
    const mainStep = (layerSizes.size
        ? [...layerSizes.values()].reduce((a, b) => a + b, 0) / layerSizes.size
        : defaultLayerSize) + mainGap;
    const layoutNodes = [];
    const layoutNodeMap = new Map();
    for (const node of spec.nodes) {
        const layer = isTB
            ? (node.row ?? autoLayer.get(node.id) ?? 0)
            : (node.col ?? autoLayer.get(node.id) ?? 0);
        const cross = bestCross.get(node.id) ?? 0;
        const meta = layerMeta.get(layer);
        const span = meta.maxCross - meta.minCross;
        // Center single/fewer nodes cleanly unless they have explicit grid placement
        const hasExplicitCross = isTB ? node.col !== undefined : node.row !== undefined;
        const centerOffset = hasExplicitCross ? 0 : (globalMaxSpan - span) / 2;
        const col = isTB ? cross : layer;
        const row = isTB ? layer : cross;
        const size = sizes.get(node.id);
        const mainPos = layerOffset(layer);
        const crossPos = (cross - meta.minCross + centerOffset) * crossStep;
        const cellW = isTB ? slotSize : layerSizes.get(layer);
        const cellH = isTB ? layerSizes.get(layer) : slotSize;
        const computedX = node.x ??
            PAD_X + extraSide + (isTB ? crossPos : mainPos) + (cellW - size.width) / 2;
        const computedY = node.y ??
            PAD_TOP +
                headerHeight +
                extraTop +
                (isTB ? mainPos : crossPos) +
                (cellH - size.height) / 2;
        const ln = {
            node,
            col,
            row,
            x: Math.round(computedX),
            y: Math.round(computedY),
            width: size.width,
            height: size.height,
            titleLines: size.titleLines,
            subLine: size.subLine,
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
    // 5. Route edges, reserving space for special routes and their labels.
    let { edges: layoutEdges, specialBounds } = routeDiagramEdges(spec.edges, layoutNodeMap, isTB, loopDepths, reciprocalEdges);
    // A long label on a left/top reciprocal lane (or a loop) may extend
    // past the normal node padding. Translate all geometry together, then
    // re-route so the SVG, hit targets and animation coordinates agree.
    if (specialBounds) {
        const edgeShiftX = Math.max(0, Math.ceil(12 - specialBounds.minX));
        const edgeShiftY = Math.max(0, Math.ceil(headerHeight + 12 - specialBounds.minY));
        if (edgeShiftX || edgeShiftY) {
            for (const item of [...layoutNodes, ...layoutGroups]) {
                item.x += edgeShiftX;
                item.y += edgeShiftY;
            }
            ({ edges: layoutEdges, specialBounds } = routeDiagramEdges(spec.edges, layoutNodeMap, isTB, loopDepths, reciprocalEdges));
        }
    }
    // 6. Final canvas dimensions
    const maxRight = Math.max(...layoutNodes.map((n) => n.x + n.width), ...layoutGroups.map((g) => g.x + g.width), specialBounds?.maxX ?? 0, 560);
    const maxBottom = Math.max(...layoutNodes.map((n) => n.y + n.height), ...layoutGroups.map((g) => g.y + g.height), specialBounds?.maxY ?? 0, 240);
    return {
        width: Math.round(maxRight + PAD_X),
        height: Math.round(maxBottom + PAD_BOTTOM),
        headerHeight,
        nodes: layoutNodes,
        groups: layoutGroups,
        edges: layoutEdges,
        stepX: Math.round(isTB ? crossStep : mainStep),
        stepY: Math.round(isTB ? mainStep : crossStep),
    };
}
function minimizeCrossings(spec, layers, movableBlocks, incoming, outgoing, original, assignedCross) {
    // Keep the existing forward layout on ties, including crossing-free diagrams.
    const adjacent = new Map();
    for (const { from, to } of spec.edges) {
        const a = layers.get(from);
        const b = layers.get(to);
        if (a === undefined || b === undefined || Math.abs(a - b) !== 1)
            continue;
        const lower = Math.min(a, b);
        const edges = adjacent.get(lower) ?? [];
        edges.push(a < b ? [from, to] : [to, from]);
        adjacent.set(lower, edges);
    }
    let best = new Map(assignedCross);
    let minimum = countCrossings(adjacent, best);
    if (minimum > 0) {
        const initial = countCrossings(adjacent, original);
        if (initial < minimum) {
            best = original;
            minimum = initial;
        }
    }
    // The first forward pass above counts toward the eight-sweep budget.
    const reversed = movableBlocks.slice().reverse();
    let stable = 0;
    for (let pass = 1; pass < 8 && minimum > 0 && stable < 2; pass++) {
        const backward = pass % 2 === 1;
        const neighbors = backward ? outgoing : incoming;
        let changed = false;
        for (const { nodes, slots } of backward ? reversed : movableBlocks) {
            const scores = new Map(nodes.map((n) => [n.id, averageNeighborPos(n.id, neighbors, assignedCross)]));
            nodes.sort((a, b) => scores.get(a.id) - scores.get(b.id) ||
                assignedCross.get(a.id) - assignedCross.get(b.id));
            nodes.forEach((n, i) => {
                if (assignedCross.get(n.id) !== slots[i])
                    changed = true;
                assignedCross.set(n.id, slots[i]);
            });
        }
        if (!changed) {
            stable++;
            continue;
        }
        stable = 0;
        const crossings = countCrossings(adjacent, assignedCross);
        if (crossings < minimum) {
            best = new Map(assignedCross);
            minimum = crossings;
        }
    }
    return best;
}
// In source order, a crossing is a strict inversion of target positions.
// Sort tied sources by target so shared endpoints never count as crossings.
function countCrossings(adjacent, positions) {
    let count = 0;
    for (const edges of adjacent.values()) {
        if (edges.length < 2)
            continue;
        const pairs = edges.map(([a, b]) => [positions.get(a), positions.get(b)]);
        pairs.sort(([a, b], [c, d]) => a - c || b - d);
        const targets = [...new Set(pairs.map(([, target]) => target))].sort((a, b) => a - b);
        const ranks = new Map(targets.map((target, i) => [target, i + 1]));
        // A Fenwick tree keeps dense layers O(E log E), even with sparse grid slots.
        const tree = new Uint32Array(targets.length + 1);
        for (const [seen, [, target]] of pairs.entries()) {
            const rank = ranks.get(target);
            count += seen;
            for (let i = rank; i > 0; i -= i & -i)
                count -= tree[i];
            for (let i = rank; i < tree.length; i += i & -i)
                tree[i]++;
        }
    }
    return count;
}
function averageNeighborPos(id, neighbors, assignedCross) {
    const vals = (neighbors.get(id) ?? [])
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
// Match the renderer's edge-label pill dimensions.
function edgeLabelHalfWidth(edge) {
    return edge.label ? Math.max(44, Math.ceil(edge.label.length * 6.4) + 16) / 2 : 0;
}
function boundsOf(points) {
    return {
        minX: Math.min(...points.map(([x]) => x)),
        minY: Math.min(...points.map(([, y]) => y)),
        maxX: Math.max(...points.map(([x]) => x)),
        maxY: Math.max(...points.map(([, y]) => y)),
    };
}
function unionBounds(a, b) {
    return {
        minX: Math.min(a.minX, b.minX), minY: Math.min(a.minY, b.minY),
        maxX: Math.max(a.maxX, b.maxX), maxY: Math.max(a.maxY, b.maxY),
    };
}
function planSelfLoops(edges, isTB) {
    const loopDepths = new Map();
    const previous = new Map();
    let loopClearance = 0;
    for (const edge of edges) {
        if (edge.from !== edge.to)
            continue;
        const halfLabel = isTB ? edgeLabelHalfWidth(edge) : edge.label ? 10 : 0;
        const last = previous.get(edge.from);
        const depth = Math.ceil(Math.max(44, halfLabel + 16, last ? last.depth + Math.max(24, last.halfLabel + halfLabel + 12) : 0));
        loopDepths.set(edge, depth);
        previous.set(edge.from, { depth, halfLabel });
        // Leave enough cross-axis spacing before the next automatic row/column.
        // The cubic's control points also bound the entire motion path.
        const curveExtent = (edge.curve ?? "smooth") === "smooth" ? Math.ceil(depth * 4 / 3) : depth;
        loopClearance = Math.max(loopClearance, depth + halfLabel + 20, curveExtent + 20);
    }
    return { loopDepths, loopClearance };
}
function findReciprocalEdges(edges) {
    const directions = new Map();
    for (const edge of edges) {
        const targets = directions.get(edge.from) ?? new Set();
        targets.add(edge.to);
        directions.set(edge.from, targets);
    }
    return new Set(edges.filter((edge) => edge.from !== edge.to && directions.get(edge.to)?.has(edge.from)));
}
function reciprocalLabelVerticalGap(reciprocalEdges) {
    const counts = new Map();
    let gap = GAP_Y;
    for (const edge of reciprocalEdges) {
        if (!edge.label)
            continue;
        const targets = counts.get(edge.from) ?? new Map();
        const count = (targets.get(edge.to) ?? 0) + 1;
        targets.set(edge.to, count);
        counts.set(edge.from, targets);
        // Vertical routes can stack their wider pills along the gap instead
        // of moving them far from the paths. Leave a small margin at both ends.
        gap = Math.max(gap, count * (LABEL_HEIGHT + LABEL_GAP) - LABEL_GAP + 8);
    }
    return gap;
}
function staggerParallelReciprocalLabels(edges, nodes, reciprocalEdges) {
    const lanes = new Map();
    for (const routed of edges) {
        const { edge } = routed;
        if (!edge.label || !reciprocalEdges.has(edge))
            continue;
        const targets = lanes.get(edge.from) ?? new Map();
        const lane = targets.get(edge.to) ?? [];
        lane.push(routed);
        targets.set(edge.to, lane);
        lanes.set(edge.from, targets);
    }
    for (const [from, targets] of lanes) {
        for (const [to, lane] of targets) {
            if (lane.length < 2)
                continue;
            const src = nodes.get(from);
            const dst = nodes.get(to);
            const srcCx = src.x + src.width / 2;
            const srcCy = src.y + src.height / 2;
            const dstCx = dst.x + dst.width / 2;
            const dstCy = dst.y + dst.height / 2;
            const dx = dstCx - srcCx;
            const dy = dstCy - srcCy;
            const horizontal = Math.abs(dx) >= Math.abs(dy) * 0.75;
            const sign = (horizontal ? dx : dy) >= 0 ? 1 : -1;
            if (!horizontal) {
                const gapStart = dy >= 0 ? src.y + src.height : dst.y + dst.height;
                const gapEnd = dy >= 0 ? dst.y : src.y;
                const step = LABEL_HEIGHT + LABEL_GAP;
                const stackHeight = lane.length * step - LABEL_GAP;
                if (gapEnd - gapStart >= stackHeight + 8) {
                    // Keep wide labels on their side of a vertical pair, but stagger
                    // them along the paths where the space between the cards permits.
                    const first = Math.round((gapStart + gapEnd - (lane.length - 1) * step) / 2);
                    for (let i = 0; i < lane.length; i++) {
                        lane[i].labelY = first + step * (sign > 0 ? i : lane.length - 1 - i);
                    }
                    continue;
                }
            }
            const axis = horizontal ? "labelY" : "labelX";
            const center = sign * (horizontal ? (srcCy + dstCy) / 2 : (srcCx + dstCx) / 2);
            const halfExtents = lane.map((item) => horizontal ? LABEL_HEIGHT / 2 : edgeLabelHalfWidth(item.edge));
            const natural = lane.map((item) => sign * item[axis]);
            const minFirst = center + halfExtents[0] + LABEL_GAP;
            const positions = [Math.max(natural[0], minFirst)];
            for (let i = 1; i < lane.length; i++) {
                const separation = Math.ceil(halfExtents[i - 1] + halfExtents[i] + LABEL_GAP);
                positions.push(Math.max(natural[i], positions[i - 1] + separation));
            }
            // Pack this direction's pills on their own side of the centerline,
            // then move inward together as far as possible to keep them near
            // their paths. Ports and motion paths remain on the node faces.
            const meanShift = positions.reduce((sum, value, i) => sum + value - natural[i], 0) / lane.length;
            const shift = Math.min(meanShift, positions[0] - minFirst);
            for (let i = 0; i < lane.length; i++) {
                lane[i][axis] = Math.round(sign * (positions[i] - shift));
            }
        }
    }
    resolveReciprocalLabelCollisions(edges, nodes, reciprocalEdges);
}
function rectsOverlap(ax1, ay1, ax2, ay2, bx1, by1, bx2, by2, pad) {
    return ax1 < bx2 + pad && ax2 + pad > bx1 && ay1 < by2 + pad && ay2 + pad > by1;
}
function resolveReciprocalLabelCollisions(edges, nodes, reciprocalEdges) {
    const labeled = edges.filter((e) => e.edge.label && reciprocalEdges.has(e.edge));
    if (labeled.length === 0)
        return;
    const nodeList = Array.from(nodes.values());
    const halfH = LABEL_HEIGHT / 2;
    const nodePad = 4;
    const hitsNode = (cx, cy, halfW) => nodeList.some((n) => rectsOverlap(cx - halfW, cy - halfH, cx + halfW, cy + halfH, n.x, n.y, n.x + n.width, n.y + n.height, nodePad));
    const hitsPlaced = (cx, cy, halfW, placed) => placed.some((other) => {
        const ohw = edgeLabelHalfWidth(other.edge);
        return rectsOverlap(cx - halfW, cy - halfH, cx + halfW, cy + halfH, other.labelX - ohw, other.labelY - halfH, other.labelX + ohw, other.labelY + halfH, LABEL_GAP);
    });
    const placed = [];
    const needRelocate = [];
    for (const item of labeled) {
        const hw = edgeLabelHalfWidth(item.edge);
        if (!hitsNode(item.labelX, item.labelY, hw) && !hitsPlaced(item.labelX, item.labelY, hw, placed)) {
            placed.push(item);
        }
        else {
            needRelocate.push(item);
        }
    }
    for (const item of needRelocate) {
        const hw = edgeLabelHalfWidth(item.edge);
        const ox = item.labelX;
        const oy = item.labelY;
        let bestX = ox;
        let bestY = oy;
        let bestDist = Infinity;
        for (let ring = 1; ring <= 18; ring++) {
            const step = 14;
            const maxOff = ring * step;
            for (let dx = -maxOff; dx <= maxOff; dx += step) {
                for (let dy = -maxOff; dy <= maxOff; dy += step) {
                    if (Math.abs(dx) !== maxOff && Math.abs(dy) !== maxOff)
                        continue;
                    const cx = Math.round(ox + dx);
                    const cy = Math.round(oy + dy);
                    const dist = dx * dx + dy * dy;
                    if (dist >= bestDist)
                        continue;
                    if (!hitsNode(cx, cy, hw) && !hitsPlaced(cx, cy, hw, placed)) {
                        bestDist = dist;
                        bestX = cx;
                        bestY = cy;
                    }
                }
            }
            if (bestDist < Infinity)
                break;
        }
        item.labelX = bestX;
        item.labelY = bestY;
        placed.push(item);
    }
}
function routeDiagramEdges(edges, nodes, isTB, loopDepths, reciprocalEdges) {
    const outCounts = new Map();
    const inCounts = new Map();
    const outSeen = new Map();
    const inSeen = new Map();
    for (const e of edges) {
        outCounts.set(e.from, (outCounts.get(e.from) ?? 0) + 1);
        inCounts.set(e.to, (inCounts.get(e.to) ?? 0) + 1);
    }
    const layoutEdges = [];
    const detourLanes = new Map();
    const placedDetourLabels = [];
    let specialBounds;
    for (const edge of edges) {
        const src = nodes.get(edge.from);
        const dst = nodes.get(edge.to);
        if (!src || !dst)
            continue;
        const outIdx = outSeen.get(edge.from) ?? 0;
        outSeen.set(edge.from, outIdx + 1);
        const inIdx = inSeen.get(edge.to) ?? 0;
        inSeen.set(edge.to, inIdx + 1);
        const reciprocal = reciprocalEdges.has(edge);
        const curve = edge.curve ?? "smooth";
        const isLoop = edge.from === edge.to;
        const labelHalfW = edgeLabelHalfWidth(edge);
        const baseRoute = isLoop
            ? routeSelfLoop(src, isTB, loopDepths.get(edge), curve)
            : routeEdge(src, dst, outIdx, outCounts.get(edge.from) ?? 1, inIdx, inCounts.get(edge.to) ?? 1, curve, reciprocal, labelHalfW);
        const pairKey = `${edge.from}\0${edge.to}`;
        const laneIdx = detourLanes.get(pairKey) ?? 0;
        // A wide fan-out may initially choose side faces even though its
        // endpoints are in adjacent layers. The gap between those layers can
        // offer a clear route that simply increasing the side detour cannot.
        const adjacent = Math.abs(isTB ? src.row - dst.row : src.col - dst.col) === 1;
        const alternate = !isLoop && adjacent
            ? () => routeEdge(src, dst, outIdx, outCounts.get(edge.from) ?? 1, inIdx, inCounts.get(edge.to) ?? 1, curve, reciprocal, labelHalfW, !isTB)
            : undefined;
        const detoured = isLoop
            ? null
            : detourAroundNodes(baseRoute, src, dst, nodes, curve, labelHalfW, laneIdx, placedDetourLabels, alternate);
        if (detoured)
            detourLanes.set(pairKey, laneIdx + 1);
        const route = detoured ?? baseRoute;
        const { bounds, ...routed } = route;
        if (isLoop || reciprocal || detoured) {
            specialBounds = specialBounds ? unionBounds(specialBounds, bounds) : bounds;
            if (detoured && edge.label) {
                const labelBounds = {
                    minX: routed.labelX - labelHalfW,
                    maxX: routed.labelX + labelHalfW,
                    minY: routed.labelY - LABEL_HEIGHT / 2,
                    maxY: routed.labelY + LABEL_HEIGHT / 2,
                };
                specialBounds = unionBounds(specialBounds, labelBounds);
            }
        }
        const color = edge.color ?? src.node.color ?? "cyan";
        layoutEdges.push({ edge, ...routed, color });
    }
    staggerParallelReciprocalLabels(layoutEdges, nodes, reciprocalEdges);
    for (const routed of layoutEdges) {
        const { edge } = routed;
        if (!edge.label || (edge.from !== edge.to && !reciprocalEdges.has(edge)))
            continue;
        const halfWidth = edgeLabelHalfWidth(edge);
        const extent = {
            minX: routed.labelX - halfWidth,
            maxX: routed.labelX + halfWidth,
            minY: routed.labelY - LABEL_HEIGHT / 2,
            maxY: routed.labelY + LABEL_HEIGHT / 2,
        };
        specialBounds = specialBounds ? unionBounds(specialBounds, extent) : extent;
    }
    return { edges: layoutEdges, specialBounds };
}
function routeFromPoints(points, cubic, labelX, labelY) {
    const toPath = (pts) => {
        const [first, ...rest] = pts.map(([x, y]) => `${x} ${y}`);
        return cubic
            ? `M ${first} C ${rest.join(", ")}`
            : `M ${first} L ${rest.join(" L ")}`;
    };
    const [startX, startY] = points[0];
    const [endX, endY] = points[points.length - 1];
    return {
        pathD: toPath(points),
        reversePathD: toPath(points.slice().reverse()),
        labelX, labelY, startX, startY, endX, endY,
        bounds: boundsOf(points),
    };
}
function routeSelfLoop(node, isTB, depth, curve) {
    // LR loops leave the bottom face; TB loops leave the right face. Both
    // anchors stay on the same face, clear of corners and the header.
    const face = isTB ? node.x + node.width : node.y + node.height;
    const center = Math.round(isTB ? node.y + node.height / 2 : node.x + node.width / 2);
    const spread = Math.round((isTB ? node.height : node.width) * 0.22);
    const point = (along, outside) => isTB ? [face + outside, along] : [along, face + outside];
    const start = point(center - spread, 0);
    const end = point(center + spread, 0);
    const [labelX, labelY] = point(center, depth);
    if (curve === "straight") {
        // A loop cannot be a single straight segment, so use two outside segments.
        return routeFromPoints([start, point(center, depth), end], false, labelX, labelY);
    }
    const outside = curve === "smooth" ? Math.ceil(depth * 4 / 3) : depth;
    return routeFromPoints([start, point(center - spread, outside), point(center + spread, outside), end], curve === "smooth", labelX, labelY);
}
function reciprocalPort(index, total, span, sign) {
    // Keep opposite directions on opposite halves of each face, while still
    // spreading this direction's ports for nodes with other incident edges.
    const inner = Math.min(span * 0.25, 20);
    const outer = Math.min(span * 0.38, 30);
    const fraction = total <= 1 ? 0 : index / (total - 1);
    return sign * (inner + fraction * (outer - inner));
}
function sampleRoutePoints(route) {
    if (route.pathD.includes(" C ")) {
        const nums = route.pathD.match(/-?\d+(?:\.\d+)?/g)?.map(Number) ?? [];
        if (nums.length >= 8) {
            const [x0, y0, x1, y1, x2, y2, x3, y3] = nums;
            const pts = [];
            for (let i = 1; i < 20; i++) {
                const t = i / 20;
                const u = 1 - t;
                const x = u * u * u * x0 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3;
                const y = u * u * u * y0 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3;
                pts.push([x, y]);
            }
            return pts;
        }
    }
    const nums = route.pathD.match(/-?\d+(?:\.\d+)?/g)?.map(Number) ?? [];
    const vertices = [];
    for (let i = 0; i + 1 < nums.length; i += 2)
        vertices.push([nums[i], nums[i + 1]]);
    const pts = [];
    for (let seg = 0; seg + 1 < vertices.length; seg++) {
        const [ax, ay] = vertices[seg];
        const [bx, by] = vertices[seg + 1];
        for (let i = 1; i <= 10; i++) {
            const t = i / 10;
            pts.push([ax + (bx - ax) * t, ay + (by - ay) * t]);
        }
    }
    return pts;
}
function detourAroundNodes(route, src, dst, nodes, curve, labelHalfWidth, laneIdx, placedLabels, alternate) {
    const samples = sampleRoutePoints(route);
    const pad = 4;
    const blocking = [];
    for (const node of nodes.values()) {
        if (node.node.id === src.node.id || node.node.id === dst.node.id)
            continue;
        const hitsPath = samples.some(([x, y]) => x >= node.x - pad && x <= node.x + node.width + pad && y >= node.y - pad && y <= node.y + node.height + pad);
        const hitsLabel = route.labelX + labelHalfWidth + pad > node.x &&
            route.labelX - labelHalfWidth - pad < node.x + node.width &&
            route.labelY + LABEL_HEIGHT / 2 + pad > node.y &&
            route.labelY - LABEL_HEIGHT / 2 - pad < node.y + node.height;
        if (hitsPath || hitsLabel)
            blocking.push(node);
    }
    if (blocking.length === 0)
        return null;
    const srcCx = src.x + src.width / 2;
    const srcCy = src.y + src.height / 2;
    const dstCx = dst.x + dst.width / 2;
    const dstCy = dst.y + dst.height / 2;
    const horizontal = Math.abs(dstCx - srcCx) >= Math.abs(dstCy - srcCy) * 0.75;
    const start = [route.startX, route.startY];
    const end = [route.endX, route.endY];
    // Build the detour for a given extra clearance, then re-check it against every
    // card (not only the blockers of the original route). Push the lane further
    // out until the new route is clear, so a detour never runs through a sibling.
    const build = (extra) => {
        if (horizontal) {
            const maxBottom = Math.max(...blocking.map((n) => n.y + n.height));
            const laneStep = LABEL_HEIGHT + LABEL_GAP + 8;
            const targetY = Math.round(maxBottom + 24 + extra + LABEL_HEIGHT / 2 + laneIdx * laneStep);
            const midX = Math.round((route.startX + route.endX) / 2);
            if (curve === "smooth") {
                const ctrlY = Math.round((targetY - 0.125 * (route.startY + route.endY)) / 0.75);
                const span = route.endX - route.startX;
                const c1 = [Math.round(route.startX + span * 0.2), ctrlY];
                const c2 = [Math.round(route.endX - span * 0.2), ctrlY];
                return routeFromPoints([start, c1, c2, end], true, midX, targetY);
            }
            const offset = route.endX >= route.startX ? 18 : -18;
            const b1 = [route.startX + offset, targetY];
            const b2 = [route.endX - offset, targetY];
            return routeFromPoints([start, b1, b2, end], false, midX, targetY);
        }
        const maxRight = Math.max(...blocking.map((n) => n.x + n.width));
        const targetX = Math.round(maxRight + 16 + extra + labelHalfWidth + laneIdx * 28);
        const midY = Math.round((route.startY + route.endY) / 2);
        const labelY = midY + laneIdx * (LABEL_HEIGHT + LABEL_GAP);
        if (curve === "smooth") {
            const ctrlX = Math.round((targetX - 0.125 * (route.startX + route.endX)) / 0.75);
            const span = route.endY - route.startY;
            const c1 = [ctrlX, Math.round(route.startY + span * 0.2)];
            const c2 = [ctrlX, Math.round(route.endY - span * 0.2)];
            return routeFromPoints([start, c1, c2, end], true, targetX, labelY);
        }
        const offset = route.endY >= route.startY ? 18 : -18;
        const b1 = [targetX, route.startY + offset];
        const b2 = [targetX, route.endY - offset];
        return routeFromPoints([start, b1, b2, end], false, targetX, labelY);
    };
    const labelBoxAt = (x, y, halfW) => ({
        left: x - halfW,
        right: x + halfW,
        top: y - LABEL_HEIGHT / 2,
        bottom: y + LABEL_HEIGHT / 2,
    });
    const overlaps = (a, b) => a.right > b.left && a.left < b.right && a.bottom > b.top && a.top < b.bottom;
    const cardBoxes = [...nodes.values()]
        .filter((n) => n.node.id !== src.node.id && n.node.id !== dst.node.id)
        .map((n) => ({ left: n.x, right: n.x + n.width, top: n.y, bottom: n.y + n.height }));
    const clearOfCards = (candidate) => {
        const pts = denseRoutePoints(candidate);
        const box = labelBoxAt(candidate.labelX, candidate.labelY, labelHalfWidth + pad);
        for (const card of cardBoxes) {
            const hitsPath = pts.some(([x, y]) => x > card.left && x < card.right && y > card.top && y < card.bottom);
            if (hitsPath || overlaps(box, card))
                return false;
        }
        return true;
    };
    // If no clearance yields a clean route, keep the plain detour (build(0)) rather
    // than the farthest lane, which tended to be worse than the original layout.
    let candidate = build(0);
    if (!clearOfCards(candidate)) {
        let clean = null;
        for (let step = 1; step <= 8 && !clean; step++) {
            const next = build(step * 24);
            if (clearOfCards(next))
                clean = next;
        }
        if (clean)
            candidate = clean;
        else if (alternate) {
            const other = alternate();
            const box = labelBoxAt(other.labelX, other.labelY, labelHalfWidth + pad);
            const labelClear = labelHalfWidth === 0 || (![...nodes.values()].some((node) => overlaps(box, {
                left: node.x, right: node.x + node.width,
                top: node.y, bottom: node.y + node.height,
            })) && !placedLabels.some((placed) => overlaps(box, placed)));
            if (clearOfCards(other) && labelClear) {
                // Its label belongs to a different axis, so do not slide it
                // using the original detour's lane direction.
                if (labelHalfWidth > 0)
                    placedLabels.push(labelBoxAt(other.labelX, other.labelY, labelHalfWidth));
                return other;
            }
        }
    }
    // Slide the label along its lane (never off it) until it misses cards and
    // labels already placed for other pairs.
    if (labelHalfWidth > 0) {
        const horizontalLane = horizontal;
        const stepPx = horizontalLane ? labelHalfWidth * 2 + LABEL_GAP : LABEL_HEIGHT + LABEL_GAP;
        const fits = (k) => {
            const x = horizontalLane ? candidate.labelX + k * stepPx : candidate.labelX;
            const y = horizontalLane ? candidate.labelY : candidate.labelY + k * stepPx;
            const box = labelBoxAt(x, y, labelHalfWidth + pad);
            if (cardBoxes.some((card) => overlaps(box, card)))
                return null;
            if (placedLabels.some((other) => overlaps(box, other)))
                return null;
            return labelBoxAt(x, y, labelHalfWidth);
        };
        for (const k of [0, 1, -1, 2, -2, 3, -3, 4, -4]) {
            const box = fits(k);
            if (!box)
                continue;
            candidate = {
                ...candidate,
                labelX: horizontalLane ? candidate.labelX + k * stepPx : candidate.labelX,
                labelY: horizontalLane ? candidate.labelY : candidate.labelY + k * stepPx,
            };
            placedLabels.push(box);
            break;
        }
    }
    return candidate;
}
// Like sampleRoutePoints but dense enough that a sampled point cannot skip a card edge.
function denseRoutePoints(route) {
    const nums = route.pathD.match(/-?\d+(?:\.\d+)?/g)?.map(Number) ?? [];
    if (!route.pathD.includes(" C ") || nums.length < 8)
        return sampleRoutePoints(route);
    const [x0, y0, x1, y1, x2, y2, x3, y3] = nums;
    const pts = [];
    for (let i = 1; i < 200; i++) {
        const t = i / 200;
        const u = 1 - t;
        pts.push([
            u * u * u * x0 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3,
            u * u * u * y0 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3,
        ]);
    }
    return pts;
}
function routeEdge(src, dst, outIdx, outTotal, inIdx, inTotal, curve, reciprocal, labelHalfWidth, forceHorizontal) {
    const srcCx = src.x + src.width / 2;
    const srcCy = src.y + src.height / 2;
    const dstCx = dst.x + dst.width / 2;
    const dstCy = dst.y + dst.height / 2;
    const dx = dstCx - srcCx;
    const dy = dstCy - srcCy;
    // Choose primary exit/entry faces based on relative geometry, unless
    // a blocked adjacent-layer route needs the other pair of faces.
    const horizontal = forceHorizontal ?? (Math.abs(dx) >= Math.abs(dy) * 0.75);
    const sign = (horizontal ? dx : dy) >= 0 ? 1 : -1;
    const offset = (index, total, span) => reciprocal ? reciprocalPort(index, total, span, sign) : portOffset(index, total, span);
    let startX;
    let startY;
    let endX;
    let endY;
    if (horizontal) {
        const goingRight = dx >= 0;
        startX = goingRight ? src.x + src.width : src.x;
        startY = srcCy + offset(outIdx, outTotal, src.height);
        endX = goingRight ? dst.x : dst.x + dst.width;
        endY = dstCy + offset(inIdx, inTotal, dst.height);
    }
    else {
        const goingDown = dy >= 0;
        startX = srcCx + offset(outIdx, outTotal, src.width);
        startY = goingDown ? src.y + src.height : src.y;
        endX = dstCx + offset(inIdx, inTotal, dst.width);
        endY = goingDown ? dst.y : dst.y + dst.height;
    }
    startX = Math.round(startX);
    startY = Math.round(startY);
    endX = Math.round(endX);
    endY = Math.round(endY);
    const start = [startX, startY];
    const end = [endX, endY];
    const midX = Math.round((startX + endX) / 2);
    const midY = Math.round((startY + endY) / 2);
    // Vertical reciprocal lanes need room for side-by-side label pills,
    // which can be wider than the available half-face port offsets.
    const centerX = (srcCx + dstCx) / 2;
    const label = (x, y) => reciprocal
        ? horizontal
            ? [x, midY]
            : [Math.round(centerX + sign * Math.max(Math.abs(x - centerX), labelHalfWidth + 6)), midY]
        : [x, y];
    if (curve === "straight") {
        return routeFromPoints([start, end], false, ...label(midX, Math.round((startY + endY) / 2 - 8)));
    }
    if (curve === "ortho") {
        // Offset the middle bend as well as the ports, otherwise diagonal
        // reciprocal routes can share a perpendicular segment.
        const bendX = midX + (reciprocal ? sign * Math.round(Math.min(12, Math.abs(endX - startX) / 4)) : 0);
        const bendY = midY + (reciprocal ? sign * Math.round(Math.min(12, Math.abs(endY - startY) / 4)) : 0);
        if (horizontal) {
            return routeFromPoints([start, [bendX, startY], [bendX, endY], end], false, ...label(bendX, midY - 6));
        }
        return routeFromPoints([start, [startX, bendY], [endX, bendY], end], false, ...label(midX, midY - 8));
    }
    // Smooth cubic Bezier curve
    let c1;
    let c2;
    if (horizontal) {
        const dist = Math.max(36, Math.abs(endX - startX) * 0.46);
        const dir = endX >= startX ? 1 : -1;
        c1 = [Math.round(startX + dir * dist), startY];
        c2 = [Math.round(endX - dir * dist), endY];
    }
    else {
        const dist = Math.max(32, Math.abs(endY - startY) * 0.46);
        const dir = endY >= startY ? 1 : -1;
        c1 = [startX, Math.round(startY + dir * dist)];
        c2 = [endX, Math.round(endY - dir * dist)];
    }
    // Cubic Bezier midpoint at t=0.5
    const labelX = Math.round(0.125 * startX + 0.375 * c1[0] + 0.375 * c2[0] + 0.125 * endX);
    const labelY = Math.round(0.125 * startY + 0.375 * c1[1] + 0.375 * c2[1] + 0.125 * endY);
    return routeFromPoints([start, c1, c2, end], true, ...label(labelX, labelY));
}
