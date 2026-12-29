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

// Include every segment of orthogonal paths as well as the full cubic.
function samplePathPoints(pathD: string): Array<[number, number]> {
  if (pathD.includes(" C ")) {
    const nums = pathD.match(/-?\d+(?:\.\d+)?/g)!.map(Number);
    return [[nums[0], nums[1]], ...sampleCubicPoints(pathD), [nums[6], nums[7]]];
  }
  const nums = pathD.match(/-?\d+(?:\.\d+)?/g)!.map(Number);
  const points: Array<[number, number]> = [[nums[0], nums[1]]];
  for (let i = 0; i + 3 < nums.length; i += 2) {
    for (let k = 1; k <= 200; k++) {
      const t = k / 200;
      points.push([nums[i] + (nums[i + 2] - nums[i]) * t, nums[i + 1] + (nums[i + 3] - nums[i + 1]) * t]);
    }
  }
  return points;
}

function assertClearRoutes(source: string) {
  const { spec, errors } = parseDiagram(source);
  assert.deepEqual(errors, []);
  const layout = layoutDiagram(spec);
  assert.deepEqual(layoutDiagram(spec), layout, "layout must be deterministic");
  const labels: { left: number; right: number; top: number; bottom: number }[] = [];
  for (const route of layout.edges) {
    const forward = samplePathPoints(route.pathD);
    const backward = samplePathPoints(route.reversePathD).reverse();
    assert.equal(forward.length, backward.length);
    for (let i = 0; i < forward.length; i++) {
      const [x, y] = forward[i];
      assert.ok(Math.hypot(x - backward[i][0], y - backward[i][1]) < 1e-6, "reverse route differs");
      assert.ok(x >= 0 && x <= layout.width && y >= 0 && y <= layout.height, "path clipped");
      for (const node of layout.nodes) {
        if (node.node.id === route.edge.from || node.node.id === route.edge.to) continue;
        assert.ok(!(x > node.x && x < node.x + node.width && y > node.y && y < node.y + node.height),
          `${route.edge.from}->${route.edge.to} crosses card ${node.node.id}`);
      }
    }
    if (route.edge.label) {
      const halfWidth = Math.max(44, Math.ceil(route.edge.label.length * 6.4) + 16) / 2;
      const box = { left: route.labelX - halfWidth, right: route.labelX + halfWidth, top: route.labelY - 10, bottom: route.labelY + 10 };
      assert.ok(box.left >= 0 && box.right <= layout.width && box.top >= 0 && box.bottom <= layout.height, "label clipped");
      labels.push(box);
    }
  }
  const overlaps = (a: { left: number; right: number; top: number; bottom: number }, b: typeof a) =>
    a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
  labels.forEach((box, i) => {
    assert.ok(!labels.slice(0, i).some((other) => overlaps(box, other)), "labels overlap");
    for (const node of layout.nodes) {
      assert.ok(!overlaps(box, { left: node.x, right: node.x + node.width, top: node.y, bottom: node.y + node.height }), "label overlaps card");
    }
  });
}

for (const direction of ["LR", "TB"] as const) {
  for (const fan of ["in", "out"] as const) {
    for (const curve of ["smooth", "ortho"] as const) {
      test(`${direction} fan-${fan} of 2–6 nodes avoids siblings with ${curve} routing`, () => {
        for (let n = 2; n <= 6; n++) {
          const lines = Array.from({ length: n }, (_, i) =>
            (fan === "out" ? `center -> n${i}` : `n${i} -> center`) + ` curve=${curve}`);
          assertClearRoutes([`direction: ${direction}`, ...lines].join("\n"));
        }
      });
    }
  }
}

for (const direction of ["LR", "TB"] as const) {
  test(`nested skip labels remain clear in ${direction}`, () => {
    assertClearRoutes(`direction: ${direction}
a -> b
b -> c
c -> d
d -> e
b -> d "read replica"
a -> e "audit log"`);
  });
}

test("parallel skip routes remain clear over three intermediate cards", () => {
  assertClearRoutes(`gw -> auth
gw -> orders
gw -> search
auth -> db
orders -> db
search -> db
gw -> db "health"
gw -> db "metrics"`);
});

test("a clear adjacent-layer route keeps its original geometry", () => {
  const lr = layoutDiagram(parseDiagram("direction: LR\na -> b").spec).edges[0];
  const tb = layoutDiagram(parseDiagram("direction: TB\na -> b").spec).edges[0];
  assert.equal(lr.pathD, "M 252 74 C 304 74, 312 74, 364 74");
  assert.equal(tb.pathD, "M 150 112 C 150 144, 150 132, 150 164");
});
