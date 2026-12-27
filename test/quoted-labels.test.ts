import test from "node:test";
import assert from "node:assert/strict";
import { convertMermaidToWirepulse, parseDiagram, updateNodeGridInSource } from "../src/index.js";

for (const q of ['"', "'"]) {
  test(`keeps ${q}key=value${q} labels on nodes, groups and edges`, () => {
    const { spec, errors } = parseDiagram(`
      group app ${q}color=rose${q}
      node api ${q}env=prod${q} sub="col=1" group=app
      node db ${q}color=rose${q}
      api -> db ${q}status=200${q} flow=dash
    `);
    assert.deepEqual(errors, []);
    assert.equal(spec.groups[0].label, "color=rose");
    assert.equal(spec.groups[0].color, "slate");
    assert.equal(spec.nodes[0].label, "env=prod");
    assert.equal(spec.nodes[0].sublabel, "col=1");
    assert.equal(spec.nodes[1].label, "color=rose");
    assert.equal(spec.nodes[1].color, "cyan");
    assert.equal(spec.edges[0].label, "status=200");
    assert.equal(spec.edges[0].flow, "dash");
  });
}

test("preserves Mermaid labels containing an equals sign", () => {
  const source = convertMermaidToWirepulse("flowchart LR\n  A[env=prod] -->|status=200| B[DB]\n");
  const { spec, errors } = parseDiagram(source);
  assert.deepEqual(errors, []);
  assert.deepEqual(spec.nodes.map((node) => node.label), ["env=prod", "DB"]);
  assert.equal(spec.edges[0].label, "status=200");
});

test("dragging preserves coordinate-like labels and updates only real attributes", () => {
  for (const line of ['node api "x=1 or y=2" icon=server', 'node api "col=3"', "node api 'row=4'"]) {
    assert.equal(updateNodeGridInSource(line, "api", 1, 2), `${line} col=1 row=2`);
  }
  const prefix = `node "x=1" icon=server 'col=3'`;
  const moved = updateNodeGridInSource(`${prefix} "at=9,8" "col"=7 # keep`, "x=1", 1, 2);
  assert.equal(moved, `${prefix} col=1 row=2 # keep`);
  const { spec, errors } = parseDiagram(moved);
  assert.deepEqual(errors, []);
  const { id, label, col, row } = spec.nodes[0];
  assert.deepEqual([id, label, col, row], ["x=1", "col=3", 1, 2]);
});

test("quoted keys and values are still attributes when the equals sign is outside quotes", () => {
  const { spec, errors } = parseDiagram('node api "col"="3" sub="col=1" color=rose');
  assert.deepEqual(errors, []);
  const { label, col, sublabel, color } = spec.nodes[0];
  assert.deepEqual([label, col, sublabel, color], ["api", 3, "col=1", "rose"]);
});

test("an explicit label leaves later quoted attributes intact", () => {
  const line = 'node api label="API" "at=9,8"';
  const { spec, errors } = parseDiagram(`${line}\napi -> db label="OK" 'flow=dash'`);
  assert.deepEqual(errors, []);
  const { label, col, row } = spec.nodes[0];
  assert.deepEqual([label, col, row], ["API", 9, 8]);
  assert.equal(spec.edges[0].label, "OK");
  assert.equal(spec.edges[0].flow, "dash");
  assert.equal(updateNodeGridInSource(line, "api", 1, 2), 'node api label="API" col=1 row=2');
});
