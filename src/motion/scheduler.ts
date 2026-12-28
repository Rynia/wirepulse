import type { MotionDirection, MotionMode, MotionSpeed } from "./types.js";

/** The only edge data that may influence flow order. */
export interface MotionEdge {
  readonly id: string;
  readonly from: string;
  readonly to: string;
  readonly bidir?: boolean;
  readonly speed?: MotionSpeed;
}

/**
 * Scheduler input; a `DiagramSpec` is assignable as is. Nodes are left out on purpose:
 * without them the scheduler cannot see `x`/`y`/`col`/`row`, so dragging a node can
 * never change the order of the flow.
 */
export interface MotionGraph {
  readonly edges: readonly MotionEdge[];
}

/** One traversal of one edge. A `<->` edge gets two: forward and return. */
export interface MotionSlot {
  /** Index into `graph.edges`. Unlike ids, which JSON input may repeat, always unique. */
  readonly edgeIndex: number;
  readonly edgeId: string;
  readonly direction: MotionDirection;
}

export interface MotionSchedule {
  readonly mode: MotionMode;
  /** Slots per stage, in declaration order. Stages are contiguous and never empty. */
  readonly stages: readonly (readonly MotionSlot[])[];
}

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
export function scheduleMotion(
  graph: MotionGraph,
  mode: MotionMode = "cascade",
  sequential = false
): MotionSchedule {
  const { edges } = graph;
  const ranks = mode !== "cascade" ? null : sequential ? rankInOrder(edges) : rankEdges(edges);
  const stages: MotionSlot[][] = [];

  edges.forEach((edge, edgeIndex) => {
    const stage = ranks ? ranks[edgeIndex] : 0;
    (stages[stage] ??= []).push({ edgeIndex, edgeId: edge.id, direction: 1 });
    if (edge.bidir) {
      (stages[ranks ? stage + 1 : 0] ??= []).push({ edgeIndex, edgeId: edge.id, direction: -1 });
    }
  });

  return { mode, stages };
}

function rankInOrder(edges: readonly MotionEdge[]): number[] {
  let next = 0;
  return edges.map((edge) => {
    const rank = next;
    next += edge.bidir ? 2 : 1;
    return rank;
  });
}

function rankEdges(edges: readonly MotionEdge[]): number[] {
  const indexOf = new Map<string, number>();
  const successors: number[][] = [];
  const nodeIndex = (id: string): number => {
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
  const innerStages = new Array<number>(count).fill(0);
  const outgoing: number[][] = Array.from({ length: count }, () => []);
  for (const { from, to } of links) {
    const source = componentOf[from];
    const target = componentOf[to];
    if (source === target) innerStages[source] = 1;
    else outgoing[source].push(target);
  }

  // Tarjan numbers components sinks-first, so counting down visits predecessors first.
  const start = new Array<number>(count).fill(0);
  for (let source = count - 1; source >= 0; source--) {
    const next = start[source] + innerStages[source] + 1;
    for (const target of outgoing[source]) start[target] = Math.max(start[target], next);
  }

  return links.map(({ from, to }) => {
    const source = componentOf[from];
    return source === componentOf[to] ? start[source] : start[source] + innerStages[source];
  });
}

/** Tarjan's SCC algorithm, iterative so that long chains cannot overflow the call stack. */
function condense(successors: readonly (readonly number[])[]): { componentOf: number[]; count: number } {
  const size = successors.length;
  const order = new Array<number>(size).fill(-1);
  const low = new Array<number>(size).fill(0);
  const componentOf = new Array<number>(size).fill(-1);
  const cursor = new Array<number>(size).fill(0);
  const open: number[] = [];
  const path: number[] = [];
  let visited = 0;
  let count = 0;

  const enter = (node: number): void => {
    order[node] = low[node] = visited++;
    open.push(node);
    path.push(node);
  };

  for (let root = 0; root < size; root++) {
    if (order[root] !== -1) continue;
    enter(root);

    while (path.length > 0) {
      const node = path[path.length - 1];
      if (cursor[node] < successors[node].length) {
        const next = successors[node][cursor[node]++];
        if (order[next] === -1) enter(next);
        else if (componentOf[next] === -1) low[node] = Math.min(low[node], order[next]);
        continue;
      }

      path.pop();
      if (path.length > 0) {
        const parent = path[path.length - 1];
        low[parent] = Math.min(low[parent], low[node]);
      }
      if (low[node] === order[node]) {
        let member: number;
        do {
          member = open.pop()!;
          componentOf[member] = count;
        } while (member !== node);
        count++;
      }
    }
  }

  return { componentOf, count };
}
