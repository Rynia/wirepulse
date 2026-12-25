import test from "node:test";
import assert from "node:assert/strict";
import { parseDiagram } from "../src/parser.js";
import { layoutDiagram } from "../src/layout.js";

function sampleCubicPoints(pathD: string): Array<[number, number]> {
  const nums = pathD.match(/-?\d+(?:\.\d+)?/g)?.map(Number) ?? [];
  assert.equal(nums.length, 8, `expected cubic path, got ${pathD}`);
  const [x0, y0, x1, y1, x2, y2, x3, y3] = nums;
  const pts: Array<[number, number]> = [];
  for (let i = 1; i < 40; i++) {
    const t = i / 40;
    const u = 1 - t;
    pts.push([
      u * u * u * x0 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3,
      u * u * u * y0 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3,
    ]);
  }
  return pts;
}

for (const direction of ["LR", "TB"] as const) {
  test(`layer-skipping edge detours around intermediate card and grows canvas in ${direction}`, () => {
    const { spec, errors } = parseDiagram(`
direction: ${direction}
node a "Client"
node b "API"
node c "DB"
a -> b
b -> c
a -> c "direct read"
`);
    assert.deepEqual(errors, []);
    const layout = layoutDiagram(spec);
    const b = layout.nodes.find((n) => n.node.id === "b")!;
    const skip = layout.edges.find((e) => e.edge.from === "a" && e.edge.to === "c")!;
    const ab = layout.edges.find((e) => e.edge.from === "a" && e.edge.to === "b")!;

    for (const [x, y] of sampleCubicPoints(skip.pathD)) {
      const insideB = x >= b.x && x <= b.x + b.width && y >= b.y && y <= b.y + b.height;
      assert.equal(insideB, false, `skip edge point (${x.toFixed(1)}, ${y.toFixed(1)}) inside intermediate node b`);
    }

    const halfWidth = Math.max(24, skip.edge.label!.length * 3.6 + 12);
    const lLeft = skip.labelX - halfWidth;
    const lRight = skip.labelX + halfWidth;
    const lTop = skip.labelY - 10;
    const lBottom = skip.labelY + 10;

    for (const node of layout.nodes) {
      assert.ok(
        lRight < node.x || lLeft > node.x + node.width || lBottom < node.y || lTop > node.y + node.height,
        `label "${skip.edge.label}" intersects node ${node.node.id}`
      );
    }

    assert.ok(lLeft >= 0 && lRight <= layout.width, "label clipped horizontally");
    assert.ok(lTop >= 0 && lBottom <= layout.height, "label clipped vertically");

    // Adjacent-layer edge keeps normal straight/cubic routing and reversePathD mirrors skip route
    assert.ok(ab.pathD.startsWith(`M ${ab.startX} ${ab.startY} C `));
    const fwdNums = skip.pathD.match(/-?\d+(?:\.\d+)?/g)!.map(Number);
    const revNums = skip.reversePathD.match(/-?\d+(?:\.\d+)?/g)!.map(Number);
    assert.deepEqual(revNums, [fwdNums[6], fwdNums[7], fwdNums[4], fwdNums[5], fwdNums[2], fwdNums[3], fwdNums[0], fwdNums[1]]);
  });
}
