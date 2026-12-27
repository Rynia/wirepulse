import test from "node:test";
import assert from "node:assert/strict";
import { parseDiagram } from "../src/parser.js";
import { layoutDiagram } from "../src/layout.js";

function sampleCubicPoints(pathD: string): Array<[number, number]> {
  const nums = pathD.match(/-?\d+(?:\.\d+)?/g)?.map(Number) ?? [];
  assert.equal(nums.length, 8, `expected cubic path, got ${pathD}`);
  const [x0, y0, x1, y1, x2, y2, x3, y3] = nums;
  const pts: Array<[number, number]> = [];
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

test("nested skip-edge labels in TB do not overlap each other or cross cards", () => {
  const { spec, errors } = parseDiagram(`
direction: TB
a -> b
b -> c
c -> d
d -> e
b -> d "read replica"
a -> e "audit log"
`);
  assert.deepEqual(errors, []);
  const layout = layoutDiagram(spec);
  const skips = layout.edges.filter((e) => e.edge.label);
  assert.equal(skips.length, 2);

  const box = (e: (typeof skips)[number]) => {
    const hw = Math.max(24, e.edge.label!.length * 3.6 + 12);
    return { left: e.labelX - hw, right: e.labelX + hw, top: e.labelY - 10, bottom: e.labelY + 10 };
  };
  const [b1, b2] = skips.map(box);
  assert.ok(
    b1.right < b2.left || b2.right < b1.left || b1.bottom < b2.top || b2.bottom < b1.top,
    "detoured labels overlap each other"
  );

  for (const e of skips) {
    if (e.edge.from === e.edge.to) continue;
    for (const n of layout.nodes) {
      if (n.node.id === e.edge.from || n.node.id === e.edge.to) continue;
      const hits = sampleCubicPoints(e.pathD).filter(
        ([x, y]) => x > n.x && x < n.x + n.width && y > n.y && y < n.y + n.height
      );
      assert.equal(hits.length, 0, `${e.edge.from}->${e.edge.to} crosses card ${n.node.id}`);
    }
  }
});

test("when no detour clearance is clean, the plain detour is kept instead of the farthest lane", () => {
  // Here every clearance step still crosses or overlaps a card, so the layout must
  // fall back to the first detour (build(0)) rather than the widest one (~x=599).
  const { spec, errors } = parseDiagram(`
direction: TB
n0 -> n1
n1 -> n2
n2 -> n3
n3 -> n4
n4 -> n5
n5 -> n6
n6 -> n7
n7 -> n8
n8 -> n0 "L2"
n0 -> n8 "L0"
`);
  assert.deepEqual(errors, []);
  const layout = layoutDiagram(spec);
  const back = layout.edges.find((e) => e.edge.from === "n8" && e.edge.to === "n0");
  assert.ok(back, "missing n8 -> n0 edge");
  const xs = sampleCubicPoints(back.pathD).map(([x]) => x);
  assert.ok(Math.max(...xs) < 400, `detour lane too far out: max x ${Math.max(...xs)}`);
});
