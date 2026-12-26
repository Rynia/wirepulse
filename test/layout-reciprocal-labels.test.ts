import test from "node:test";
import assert from "node:assert/strict";
import { parseDiagram } from "../src/parser.js";
import { layoutDiagram } from "../src/layout.js";

function labelBox(edge: ReturnType<typeof layoutDiagram>["edges"][number]) {
  const halfWidth = Math.max(24, edge.edge.label!.length * 3.6 + 12);
  return {
    left: edge.labelX - halfWidth,
    right: edge.labelX + halfWidth,
    top: edge.labelY - 10,
    bottom: edge.labelY + 10,
  };
}

function assertClearLabels(source: string) {
  const { spec, errors } = parseDiagram(source);
  assert.deepEqual(errors, []);
  const layout = layoutDiagram(spec);
  const labeled = layout.edges.filter((e) => e.edge.label);
  const boxes = labeled.map(labelBox);

  for (let i = 0; i < boxes.length; i++) {
    const a = boxes[i];
    for (const node of layout.nodes) {
      assert.ok(
        a.right < node.x || a.left > node.x + node.width || a.bottom < node.y || a.top > node.y + node.height,
        `label "${labeled[i].edge.label}" (${a.left},${a.top}..${a.right},${a.bottom}) intersects node "${node.node.id}" (${node.x},${node.y}..${node.x + node.width},${node.y + node.height})`
      );
    }
    for (let j = i + 1; j < boxes.length; j++) {
      const b = boxes[j];
      assert.ok(
        a.right < b.left || b.right < a.left || a.bottom < b.top || b.bottom < a.top,
        `labels "${labeled[i].edge.label}" and "${labeled[j].edge.label}" overlap`
      );
    }
  }
}

test("parallel reciprocal edge labels on diagonal TB pair clear all cards and each other", () => {
  assertClearLabels(`
direction: TB
node n0
node n1
node n2
n0 -> n1
n0 -> n2 "publish event"
n0 -> n2 "retry event"
n2 -> n0 "acknowledge"
`);
});

test("mirrored diagonal TB pair (n2 to lower left) clears all cards and labels", () => {
  assertClearLabels(`
direction: TB
node n0 x=384 y=36
node n2 x=216 y=164
n0 -> n2 "publish event"
n0 -> n2 "retry event"
n2 -> n0 "acknowledge"
`);
});
