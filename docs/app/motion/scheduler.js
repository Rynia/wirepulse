/**
 * Assigns every edge traversal to a stage.
 *
 * - `parallel`: everything runs in a single stage.
 * - `cascade`: an edge fires once every edge leading into its source has fired
 *   (longest-path ranking). Edges on a cycle share a stage, and edges leaving the cycle
 *   follow it. The return trip of a `<->` edge runs in the stage after its forward trip
 *   and does not take part in ranking.
 * - `cascade` with `sequential`: one edge after another in declaration order, for sequence
 *   diagrams, where the graph (request, response, request…) would be a single cycle.
 */
export function scheduleMotion(graph, mode = "cascade", sequential = false) {
    const { edges } = graph;
    const ranks = mode !== "cascade" ? null : sequential ? rankInOrder(edges) : rankEdges(edges);
    const stages = [];
    edges.forEach((edge, edgeIndex) => {
        const stage = ranks ? ranks[edgeIndex] : 0;
        (stages[stage] ??= []).push({ edgeIndex, edgeId: edge.id, direction: 1 });
        if (edge.bidir) {
            (stages[ranks ? stage + 1 : 0] ??= []).push({ edgeIndex, edgeId: edge.id, direction: -1 });
        }
    });
    return { mode, stages };
}
function rankInOrder(edges) {
    let next = 0;
    return edges.map((edge) => {
        const rank = next;
        next += edge.bidir ? 2 : 1;
        return rank;
    });
}
function rankEdges(edges) {
    const indexOf = new Map();
    const successors = [];
    const nodeIndex = (id) => {
        let index = indexOf.get(id);
        if (index === undefined) {
            index = successors.length;
            indexOf.set(id, index);
            successors.push([]);
        }
        return index;
    };
    const links = edges.map((edge) => {
        const from = nodeIndex(edge.from);
        const to = nodeIndex(edge.to);
        successors[from].push(to);
        return { from, to };
    });
    const { componentOf, count } = condense(successors);
    // A component containing a cycle (or self-loop) spends one stage on its own edges.
    const innerStages = new Array(count).fill(0);
    const outgoing = Array.from({ length: count }, () => []);
    for (const { from, to } of links) {
        const source = componentOf[from];
        const target = componentOf[to];
        if (source === target)
            innerStages[source] = 1;
        else
            outgoing[source].push(target);
    }
    // Tarjan numbers components sinks-first, so counting down visits predecessors first.
    const start = new Array(count).fill(0);
    for (let source = count - 1; source >= 0; source--) {
        const next = start[source] + innerStages[source] + 1;
        for (const target of outgoing[source])
            start[target] = Math.max(start[target], next);
    }
    return links.map(({ from, to }) => {
        const source = componentOf[from];
        return source === componentOf[to] ? start[source] : start[source] + innerStages[source];
    });
}
/** Tarjan's SCC algorithm, iterative so that long chains cannot overflow the call stack. */
function condense(successors) {
    const size = successors.length;
    const order = new Array(size).fill(-1);
    const low = new Array(size).fill(0);
    const componentOf = new Array(size).fill(-1);
    const cursor = new Array(size).fill(0);
    const open = [];
    const path = [];
    let visited = 0;
    let count = 0;
    const enter = (node) => {
        order[node] = low[node] = visited++;
        open.push(node);
        path.push(node);
    };
    for (let root = 0; root < size; root++) {
        if (order[root] !== -1)
            continue;
        enter(root);
        while (path.length > 0) {
            const node = path[path.length - 1];
            if (cursor[node] < successors[node].length) {
                const next = successors[node][cursor[node]++];
                if (order[next] === -1)
                    enter(next);
                else if (componentOf[next] === -1)
                    low[node] = Math.min(low[node], order[next]);
                continue;
            }
            path.pop();
            if (path.length > 0) {
                const parent = path[path.length - 1];
                low[parent] = Math.min(low[parent], low[node]);
            }
            if (low[node] === order[node]) {
                let member;
                do {
                    member = open.pop();
                    componentOf[member] = count;
                } while (member !== node);
                count++;
            }
        }
    }
    return { componentOf, count };
}
