import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { layoutDiagram } from "../../src/layout.js";
import { parseDiagram } from "../../src/parser.js";
import { buildMotionTimeline, scheduleMotion } from "../../src/motion/index.js";
import type { MotionEdge, MotionGraph, MotionTimeline } from "../../src/motion/index.js";

/** `"a>b"` is a directed edge, `"a<>b"` a bidirectional one; the text doubles as the edge id. */
function graph(...edges: Array<string | [string, Partial<MotionEdge>]>): MotionGraph {
  return {
    edges: edges.map((entry) => {
      const [id, extra] = typeof entry === "string" ? [entry, {}] : entry;
      const [from, to] = id.split(/<?>/);
      return { id, from, to, bidir: id.includes("<>"), ...extra };
    }),
  };
}

/** Stages as edge ids; return trips are marked with a trailing `~`. */
function stagesOf(input: MotionGraph): string[][] {
  return scheduleMotion(input).stages.map((slots) =>
    slots.map((slot) => slot.edgeId + (slot.direction === -1 ? "~" : ""))
  );
}

function assertSharedLoop(timeline: MotionTimeline): void {
  let previousEnd = 0;
  for (const stage of timeline.stages) {
    assert.equal(stage.startMs, previousEnd, "a stage starts exactly when the previous one ends");
    assert.equal(stage.endMs, Math.max(...stage.slots.map((slot) => slot.endMs)));
    for (const slot of stage.slots) {
      assert.equal(slot.startMs, stage.startMs);
      assert.equal(slot.startPct, stage.startPct);
      assert.ok(slot.startPct >= 0 && slot.startPct < slot.endPct && slot.endPct <= 100);
      assert.ok(Math.abs((slot.startPct / 100) * timeline.loopMs - slot.startMs) < 0.1);
      assert.ok(Math.abs((slot.endPct / 100) * timeline.loopMs - slot.endMs) < 0.1);
    }
    previousEnd = stage.endMs;
  }
  assert.equal(previousEnd + timeline.dwellMs, timeline.loopMs);
}

const AGENT_PIPELINE = graph(
  "user>api",
  "api>agent",
  "agent>db",
  "agent>tools",
  "db>output",
  "tools>output"
);

describe("motion scheduler", () => {
  it("fires fan-out branches together and joins after them", () => {
    assert.deepEqual(stagesOf(AGENT_PIPELINE), [
      ["user>api"],
      ["api>agent"],
      ["agent>db", "agent>tools"],
      ["db>output", "tools>output"],
    ]);
  });

  it("holds a join until its longest incoming path has arrived", () => {
    assert.deepEqual(stagesOf(graph("d>e", "a>d", "a>b", "b>c", "c>d")), [
      ["a>d", "a>b"],
      ["b>c"],
      ["c>d"],
      ["d>e"],
    ]);
  });

  it("runs a cycle as one stage between its incoming and outgoing edges", () => {
    assert.deepEqual(stagesOf(graph("in>a", "a>b", "b>c", "c>a", "b>out", "out>end")), [
      ["in>a"],
      ["a>b", "b>c", "c>a"],
      ["b>out"],
      ["out>end"],
    ]);
  });

  it("ranks separate cycles one after another", () => {
    assert.deepEqual(stagesOf(graph("a>b", "b>a", "b>c", "c>d", "d>c")), [
      ["a>b", "b>a"],
      ["b>c"],
      ["c>d", "d>c"],
    ]);
  });

  it("treats a self-loop as a cycle", () => {
    assert.deepEqual(stagesOf(graph("a>b", "b>b", "b>c")), [["a>b"], ["b>b"], ["b>c"]]);
  });

  it("ranks <-> by declaration direction and gives the return trip its own later slot", () => {
    assert.deepEqual(stagesOf(graph("a<>b", "b>c")), [["a<>b"], ["a<>b~", "b>c"]]);
    assert.deepEqual(stagesOf(graph("a>b", "b<>c")), [["a>b"], ["b<>c"], ["b<>c~"]]);
  });

  it("handles disconnected parts, unique slots for repeated ids, and empty graphs", () => {
    assert.deepEqual(stagesOf(graph("a>b", "x>y", "y>z")), [["a>b", "x>y"], ["y>z"]]);
    const { stages } = scheduleMotion(graph("a>b", "a>b"));
    assert.deepEqual(stages[0].map((slot) => slot.edgeIndex), [0, 1]);
    assert.deepEqual(stagesOf(graph()), []);
  });

  it("does not overflow the stack on very long chains", () => {
    const edges = Array.from({ length: 20_000 }, (_, i) => `n${i}>n${i + 1}`);
    assert.equal(scheduleMotion(graph(...edges)).stages.length, 20_000);
  });

  it("puts every traversal in a single stage in parallel mode", () => {
    const { stages } = scheduleMotion(graph("a>b", "b<>c"), "parallel");
    assert.deepEqual(
      stages.map((slots) => slots.map((slot) => [slot.edgeId, slot.direction])),
      [[["a>b", 1], ["b<>c", 1], ["b<>c", -1]]]
    );
  });

  it("ignores node coordinates, layout direction and layout itself", () => {
    const source = (direction: string): string =>
      `direction: ${direction}\nnode a "A"\nnode b "B"\nnode c "C"\nnode d "D"\na -> b\na -> c\nb <-> d\nc -> d`;
    const { spec, errors } = parseDiagram(source("LR"));
    assert.deepEqual(errors, []);
    const expected = buildMotionTimeline(spec);
    assert.equal(expected.stages.length, 3);

    // Reverse the visual order completely.
    const dragged = structuredClone(spec);
    dragged.nodes.forEach((node, i) => {
      Object.assign(node, { x: 2000 - i * 400, y: 900 - i * 200, col: 9 - i, row: 9 - i });
    });
    assert.notDeepEqual(
      layoutDiagram(dragged).nodes.map((node) => [node.x, node.y]),
      layoutDiagram(spec).nodes.map((node) => [node.x, node.y])
    );
    assert.deepEqual(buildMotionTimeline(dragged), expected);
    assert.deepEqual(buildMotionTimeline(parseDiagram(source("TB")).spec), expected);
  });

  it("is deterministic, leaves its input alone and ranks independently of declaration order", () => {
    const input = graph("in>a", "a>b", "b>a", "b<>c", "c>d", "a>d");
    const before = structuredClone(input);
    const first = JSON.stringify(buildMotionTimeline(input));
    for (let i = 0; i < 20; i++) assert.equal(JSON.stringify(buildMotionTimeline(input)), first);
    assert.deepEqual(input, before);

    const sorted = (stages: string[][]): string[][] => stages.map((stage) => [...stage].sort());
    assert.deepEqual(sorted(stagesOf({ edges: [...input.edges].reverse() })), sorted(stagesOf(input)));
  });
});

describe("motion timeline", () => {
  it("gives each of 4 stages 1.2 s, plus a rest of the same length", () => {
    const timeline = buildMotionTimeline(AGENT_PIPELINE);
    assert.equal(timeline.loopMs, 6000);
    assert.equal(timeline.dwellMs, 1200);
    assert.deepEqual(
      timeline.stages.map((stage) => [stage.startMs, stage.endMs, stage.startPct, stage.endPct]),
      [
        [0, 1200, 0, 20],
        [1200, 2400, 20, 40],
        [2400, 3600, 40, 60],
        [3600, 4800, 60, 80],
      ]
    );
    assertSharedLoop(timeline);
  });

  it("scales the whole loop with the global speed", () => {
    const [slow, normal, fast] = (["slow", "normal", "fast"] as const).map((speed) =>
      buildMotionTimeline(AGENT_PIPELINE, { speed })
    );
    assert.deepEqual([slow.loopMs, normal.loopMs, fast.loopMs], [9000, 6000, 3600]);
    for (const timeline of [slow, normal, fast]) {
      assertSharedLoop(timeline);
      assert.deepEqual(
        timeline.stages.map((stage) => stage.endPct),
        [20, 40, 60, 80]
      );
    }
  });

  it("delays the next stage until the slowest edge of the current one has finished", () => {
    const timeline = buildMotionTimeline(
      graph("a>b", ["b>c", { speed: "slow" }], ["b>d", { speed: "fast" }], "c>e", "d>e")
    );
    const [, branch, join] = timeline.stages;
    assert.deepEqual(
      branch.slots.map((slot) => [slot.edgeId, slot.startMs, slot.endMs]),
      [
        ["b>c", 1200, 3000],
        ["b>d", 1200, 1920],
      ]
    );
    assert.equal(join.startMs, 3000);
    assert.equal(timeline.loopMs, 5400);
    assertSharedLoop(timeline);
  });

  it("lets a stage shrink when all of its edges are faster than the global speed", () => {
    const timeline = buildMotionTimeline(graph(["a>b", { speed: "fast" }], "b>c"), { speed: "slow" });
    assert.deepEqual(timeline.stages.map((stage) => stage.endMs), [720, 2520]);
    assertSharedLoop(timeline);
  });

  it("keeps loops aligned when percentages do not divide evenly", () => {
    const edges = Array.from({ length: 100 }, (_, i): [string, Partial<MotionEdge>] => [
      `n${i}${i % 7 === 0 ? "<>" : ">"}n${i + 1}`,
      { speed: (["slow", "normal", "fast"] as const)[i % 3] },
    ]);
    assertSharedLoop(buildMotionTimeline(graph(...edges)));
  });

  it("shares one loop in parallel mode too", () => {
    const timeline = buildMotionTimeline(graph("a>b", ["b>c", { speed: "fast" }]), { mode: "parallel" });
    assert.equal(timeline.loopMs, 2500);
    assert.deepEqual(timeline.stages[0].slots.map((slot) => slot.endPct), [100, 60]);
    assertSharedLoop(timeline);
  });

  it("never yields an unusable duration", () => {
    for (const mode of ["cascade", "parallel"] as const) {
      const timeline = buildMotionTimeline(graph(), { mode });
      assert.deepEqual(timeline.stages, []);
      assert.ok(timeline.loopMs > 0);
    }
    for (const speed of ["abc", "constructor"]) {
      assert.throws(() => buildMotionTimeline(graph("a>b"), { speed: speed as "slow" }), RangeError);
      assert.throws(() => buildMotionTimeline(graph(["a>b", { speed: speed as "slow" }])), RangeError);
    }
  });
});
