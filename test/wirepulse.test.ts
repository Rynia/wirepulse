import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import {
  compileDiagram,
  convertComposeToWirepulse,
  convertComposeWithWarnings,
  convertMermaidToWirepulse,
  convertMermaidWithWarnings,
  extractSourceFromSvg,
  generateWirepulseFromSnapshot,
  getTemplateById,
  handleMcpRequest,
  isDockerComposeSource,
  isMermaidSource,
  layoutDiagram,
  parseDiagram,
  parseDockerCompose,
  parseGitHubRepoRef,
  renderSvg,
  startStudioServer,
  TEMPLATES,
  updateNodeGridInSource,
  validateSvg,
  analyzeGitHubRepo,
  collectWorkspacePackages,
  discoverWorkspaceDirs,
  matchWorkspaceGlob,
  parsePnpmWorkspaceYaml,
  resolveWorkspaceGlobs,
} from "../src/index.js";
import type { WorkspacePackage } from "../src/index.js";
import { buildLocalSnapshot } from "../src/repo-local.js";
import {
  estimateTextWidth,
  measureNode,
  SUB_PX,
  truncateToWidth,
  wrapLabel,
} from "../src/text-metrics.js";

describe("parseDiagram (DSL & JSON)", () => {
  it("parses headers, groups, nodes, edges, and bidirectional arrows", () => {
    const src = `
# Sample architecture
title: Demo Flow
subtitle: Edge to DB
theme: auto
direction: LR
speed: fast

group core "Core API" color=violet
node web "Web App" sub="React" icon=browser color=cyan pulse=true
node api "API" sub="Node" icon=server color=violet badge="p99 3ms" group=core
node db "Postgres" icon=database color=emerald col=2 row=0

web -> api "HTTPS" flow=packet packets=2 color=cyan
api <-> db "SQL" flow=dash curve=ortho
`;
    const { spec, errors } = parseDiagram(src);
    assert.equal(errors.length, 0);
    assert.equal(spec.title, "Demo Flow");
    assert.equal(spec.subtitle, "Edge to DB");
    assert.equal(spec.theme, "auto");
    assert.equal(spec.speed, "fast");
    assert.equal(spec.groups.length, 1);
    assert.equal(spec.nodes.length, 3);
    assert.equal(spec.edges.length, 2);
    assert.equal(spec.edges[0].packets, 2);
    assert.equal(spec.edges[1].bidir, true);
    assert.equal(spec.edges[1].curve, "ortho");
    assert.equal(spec.nodes[2].col, 2);
    assert.equal(spec.nodes[2].row, 0);
  });

  it("merges JSON nodes and creates undeclared edge endpoints like the DSL", () => {
    const { spec, errors } = parseDiagram(JSON.stringify({
      nodes: [{ id: "api", label: "Old" }, { id: "api", label: "API" }],
      edges: [{ from: "api", to: "db" }, { from: "db", to: "cache" }],
    }));
    assert.deepEqual(errors, []);
    assert.deepEqual(spec.nodes.map(({ id, label, icon, color }) => ({ id, label, icon, color })), [
      { id: "api", label: "API", icon: "box", color: "cyan" },
      { id: "db", label: "db", icon: "box", color: "slate" },
      { id: "cache", label: "cache", icon: "box", color: "slate" },
    ]);
    assert.deepEqual(spec.edges.map(({ from, to }) => [from, to]), [["api", "db"], ["db", "cache"]]);
    const svg = renderSvg(spec);
    assert.match(svg, /data-node-id="db"/);
    assert.match(svg, /data-node-id="cache"/);
    assert.equal((svg.match(/class="wp-edge" /g) ?? []).length, 2);
    assert.equal(validateSvg(svg).githubSafe, true);
  });

  it("reports malformed JSON entries by collection and index without dropping valid entries", () => {
    const { spec, errors } = parseDiagram(JSON.stringify({
      groups: [null, { id: "team" }, { label: "Missing" }],
      nodes: [{ id: "api" }, {}, 42],
      edges: [{ from: "api", to: "db" }, { from: "api" }, null],
    }));
    assert.deepEqual(errors.map(({ message }) => message.match(/(?:groups|nodes|edges)\[\d+\]/)?.[0]), [
      "groups[0]", "groups[2]", "nodes[1]", "nodes[2]", "edges[1]", "edges[2]",
    ]);
    assert.deepEqual(spec.groups.map(({ id }) => id), ["team"]);
    assert.deepEqual(spec.nodes.map(({ id }) => id), ["api", "db"]);
    assert.equal(spec.edges.length, 1);
  });

  it("reports JSON collections that are not arrays", () => {
    const { errors } = parseDiagram(JSON.stringify({ groups: {}, nodes: "api", edges: null }));
    assert.deepEqual(errors.map(({ message }) => message), [
      "groups must be an array.", "nodes must be an array.", "edges must be an array.",
    ]);
  });

  it("parses JSON diagram specs cleanly", () => {
    const json = JSON.stringify({
      title: "JSON Spec",
      theme: "midnight",
      nodes: [
        { id: "a", label: "Client", icon: "user", color: "cyan" },
        { id: "b", label: "Server", icon: "server", color: "emerald" },
      ],
      edges: [{ from: "a", to: "b", label: "RPC", flow: "pulse" }],
    });
    const { spec, errors } = parseDiagram(json);
    assert.equal(errors.length, 0);
    assert.equal(spec.nodes.length, 2);
    assert.equal(spec.edges.length, 1);
    assert.equal(spec.edges[0].flow, "pulse");
  });

  it("updates node grid coordinates in source text without clobbering other attributes", () => {
    const src = `node api "API Gateway" icon=shield color=violet\nnode db "DB" col=1 row=0`;
    const updated1 = updateNodeGridInSource(src, "api", 2, 1);
    assert.ok(updated1.includes('node api "API Gateway" icon=shield color=violet col=2 row=1'));
    const updated2 = updateNodeGridInSource(updated1, "db", 3, 2);
    assert.ok(updated2.includes('node db "DB" col=3 row=2'));
  });

  it("moves only the exact node id and preserves dollar sequences, comments, and CRLF", () => {
    const gateway = 'node api-gateway "Gateway" col=1 row=0';
    const api = '  node api "API $& $$ $1" sub="col=1"';
    const comment = '\t # keep col=7 row=8 at=1,2 x=3 y=4 $&';
    const src = `${gateway}\r\n${api}${comment}\r\napi -> api-gateway\r\n`;
    const updated = updateNodeGridInSource(src, "api", 2, 1);
    assert.equal(updated, `${gateway}\r\n${api} col=2 row=1${comment}\r\napi -> api-gateway\r\n`);

    const { spec, errors } = parseDiagram(updated);
    assert.deepEqual(errors, []);
    assert.deepEqual(spec.nodes.map(({ id, col, row }) => [id, col, row]), [
      ["api-gateway", 1, 0], ["api", 2, 1],
    ]);
    assert.equal(spec.nodes[1].label, "API $& $$ $1");
    assert.equal(spec.nodes[1].sublabel, "col=1");
  });

  it("leaves coordinate-like text inside both quote styles alone, including escaped quotes", () => {
    const prefix = String.raw`node api "API \" # at=1,2 x=3 y=4 col=5 row=6" sub='it\'s # col=1 row=2' custom-col=8`;
    const src = `${prefix} row=4# tail\n`;
    assert.equal(updateNodeGridInSource(src, "api", 2, 1), `${prefix} row=1 col=2# tail\n`);
  });

  it("replaces grid coordinates and clears alternate and absolute positioning attributes", () => {
    const src = '\tNODE api color=cyan COL=-3 x=1e2 row=5.5 at=-1,2 y=-.5 icon=server';
    const updated = updateNodeGridInSource(src, "api", 2, 1);
    assert.equal(updated, '\tNODE api color=cyan COL=2 row=1 icon=server');
    const { spec, errors } = parseDiagram(updated);
    assert.deepEqual(errors, []);
    const { col, row, x, y } = spec.nodes[0];
    assert.deepEqual([col, row, x, y], [2, 1, undefined, undefined]);
  });

  it("updates later quoted coordinate keys that the parser treats as attributes", () => {
    const src = 'node api col=1 "col"=7 row=0';
    const { spec, errors } = parseDiagram(updateNodeGridInSource(src, "api", 2, 1));
    assert.deepEqual(errors, []);
    const { col, row } = spec.nodes[0];
    assert.deepEqual([col, row], [2, 1]);
  });

  it("clears decoded positioning aliases without changing other source text", () => {
    const prefix = String.raw`node api "API \" $& $$ $1" sub='it\'s # at=9,8'`;
    const src = `# header\r\n${prefix} 'r'ow=7 "at=9,8" 'X'=30 y"=40"\t# tail\nnode db\r\n`;
    const updated = updateNodeGridInSource(src, "api", 2, 1);
    const { spec, errors } = parseDiagram(updated);
    assert.deepEqual(errors, []);
    const { col, row, x, y } = spec.nodes[0];
    assert.deepEqual([col, row, x, y], [2, 1, undefined, undefined]);
    assert.equal(updated, `# header\r\n${prefix} row=1 col=2\t# tail\nnode db\r\n`);
  });

  it("matches ids containing punctuation literally and leaves unmatched source unchanged", () => {
    const src = 'node api.v2-extra col=8\nnode api.v2+ "API"\r\n# node api\napi -> api.v2+';
    assert.equal(updateNodeGridInSource(src, "api", 2, 1), src);
    assert.equal(
      updateNodeGridInSource(src, "api.v2+", 2, 1),
      'node api.v2-extra col=8\nnode api.v2+ "API" col=2 row=1\r\n# node api\napi -> api.v2+',
    );
  });

  it("reports line-numbered syntax diagnostics on unknown lines", () => {
    const { errors } = parseDiagram("theme: unknown-theme\nbogus statement here");
    assert.equal(errors.length, 2);
    assert.equal(errors[0].line, 1);
    assert.equal(errors[1].line, 2);
  });
});

describe("layoutDiagram", () => {
  for (const direction of ["LR", "TB"]) {
    it(`keeps non-members outside the group box during ${direction} sweeps`, () => {
      const { spec } = parseDiagram(`
direction: ${direction}
group g "Group"
node a0 "A0" group=g
node a1 "A1" group=g
node a2 "A2"
node b0 "B0" group=g
node b1 "B1" group=g
node b2 "B2"
a0 -> b0
a0 -> b1
a1 -> b2
a2 -> b1
`);
      const { nodes, groups: [box] } = layoutDiagram(spec);
      for (const id of ["a2", "b2"]) {
        const node = nodes.find((n) => n.node.id === id)!;
        assert.ok(
          node.x + node.width <= box.x || node.x >= box.x + box.width ||
          node.y + node.height <= box.y || node.y >= box.y + box.height,
          `${id} overlaps group g`
        );
      }
    });

    it(`reduces adjacent edge crossings deterministically in ${direction}`, () => {
      const { spec } = parseDiagram(`
direction: ${direction}
group clients "Clients"
node a "A" group=clients
node b "B" group=clients
node c "C" group=clients
node d "D" group=clients
node e "E" group=clients
node f "F" group=clients
node x "X"
node y "Y"
node z "Z"
a -> x
b -> y
c -> z
d -> x
e -> y
f -> z
`);
      const layout = layoutDiagram(spec);
      assert.deepEqual(layoutDiagram(spec), layout);
      const cross = (id: string) => {
        const node = layout.nodes.find((n) => n.node.id === id)!;
        return direction === "LR" ? node.row : node.col;
      };
      // The original forward pass leaves b-d, c-d and c-e crossing.
      let crossings = 0;
      for (const [i, a] of spec.edges.entries()) {
        for (const b of spec.edges.slice(i + 1)) {
          if ((cross(a.from) - cross(b.from)) * (cross(a.to) - cross(b.to)) < 0) crossings++;
        }
      }
      assert.equal(crossings, 0);
      assert.equal(layout.nodes.filter((n) => n.node.group === "clients").length, 6);
    });
  }

  it("keeps the geometry of a simple chain and respects pinned positions", () => {
    const { spec } = parseDiagram(`
node a "A"
node b "B"
node c "C"
a -> b
b -> c
`);
    assert.deepEqual(layoutDiagram(spec).nodes.map((n) => [n.x, n.y]), [
      [48, 36], [364, 36], [680, 36],
    ]);
    const pinned = parseDiagram(`
node a "A" row=0
node b "B" row=1
node c "C" col=1 row=0
node d "D" col=1 row=1
a -> d
b -> c
`);
    assert.deepEqual(layoutDiagram(pinned.spec).nodes.map((n) => [n.col, n.row]), [
      [0, 0], [0, 1], [1, 0], [1, 1],
    ]);
  });

  it("handles cyclic graphs without infinite loops and computes group bounds", () => {
    const { spec } = parseDiagram(`
group g1 "Ring" color=cyan
node a "A" group=g1
node b "B" group=g1
node c "C"
a -> b
b -> a
b -> c
`);
    const layout = layoutDiagram(spec);
    assert.equal(layout.nodes.length, 3);
    assert.equal(layout.groups.length, 1);
    assert.ok(layout.width > 500);
    assert.ok(layout.height > 200);

    const g1 = layout.groups[0];
    const nodeA = layout.nodes.find((n) => n.node.id === "a")!;
    assert.ok(g1.x < nodeA.x);
    assert.ok(g1.y < nodeA.y);
    assert.ok(g1.x + g1.width > nodeA.x + nodeA.width);
  });


  // The generated paths use integer pairs in M/L/C commands. Cubic control
  // points are included: their convex hull bounds the whole animated path.
  function pathPoints(pathD: string): [number, number][] {
    const values = pathD.match(/-?\d+(?:\.\d+)?/g)!.map(Number);
    const points: [number, number][] = [];
    for (let i = 0; i < values.length; i += 2) points.push([values[i], values[i + 1]]);
    return points;
  }

  function labelBox(edge: ReturnType<typeof layoutDiagram>["edges"][number]) {
    const halfWidth = Math.max(44, Math.ceil(edge.edge.label!.length * 6.4) + 16) / 2;
    return {
      left: edge.labelX - halfWidth,
      right: edge.labelX + halfWidth,
      top: edge.labelY - 10,
      bottom: edge.labelY + 10,
    };
  }

  function assertContained(layout: ReturnType<typeof layoutDiagram>) {
    for (const edge of layout.edges) {
      const points = pathPoints(edge.pathD);
      assert.deepEqual(pathPoints(edge.reversePathD), points.slice().reverse());
      for (const [x, y] of points) {
        assert.ok(x >= 0 && x <= layout.width, `path x=${x} outside canvas`);
        assert.ok(y >= layout.headerHeight && y <= layout.height, `path y=${y} outside canvas`);
      }
      if (edge.edge.label) {
        const box = labelBox(edge);
        assert.ok(box.left >= 0 && box.right <= layout.width, "label outside canvas horizontally");
        assert.ok(box.top >= layout.headerHeight && box.bottom <= layout.height, "label outside canvas vertically");
      }
    }
  }

  for (const direction of ["LR", "TB"]) {
    for (const curve of ["smooth", "ortho", "straight"]) {
      it(`routes ${direction} ${curve} self-loops outside the node with readable labels`, () => {
        const { spec, errors } = parseDiagram(`
title: Retry loop
direction: ${direction}
node a "A"
a <-> a "${"long retry ".repeat(12).trim()}" curve=${curve} flow=packet
`);
        assert.deepEqual(errors, []);
        const layout = layoutDiagram(spec);
        const node = layout.nodes[0];
        const edge = layout.edges[0];
        const points = pathPoints(edge.pathD);
        const box = labelBox(edge);
        assert.notDeepEqual(points[0], points.at(-1));
        assert.ok(points.length > 2, "a loop needs a path outside the card");
        if (direction === "LR") {
          const bottom = node.y + node.height;
          assert.ok(points.every(([, y]) => y >= bottom));
          assert.ok(points.some(([, y]) => y > bottom + 20));
          assert.ok(box.top > bottom);
        } else {
          const right = node.x + node.width;
          assert.ok(points.every(([x]) => x >= right));
          assert.ok(points.some(([x]) => x > right + 20));
          assert.ok(box.left > right);
        }
        assertContained(layout);
        const svg = renderSvg(spec);
        assert.ok(svg.includes(`path="${edge.pathD}"`), "forward animation uses the loop");
        assert.ok(svg.includes(`path="${edge.reversePathD}"`), "reverse animation uses the loop");
        assert.equal(validateSvg(svg).githubSafe, true);
      });

      it(`separates ${direction} ${curve} reciprocal paths and labels`, () => {
        const { spec, errors } = parseDiagram(`
title: Request and response
direction: ${direction}
node a "A"
node b "B"
a -> b "request with a longer label" curve=${curve} flow=packet
b -> a "response label" curve=${curve} flow=packet
`);
        assert.deepEqual(errors, []);
        const layout = layoutDiagram(spec);
        const [forward, reverse] = layout.edges;
        assert.notEqual(forward.pathD, reverse.reversePathD);
        assert.notDeepEqual([forward.startX, forward.startY], [reverse.endX, reverse.endY]);
        assert.notDeepEqual([forward.endX, forward.endY], [reverse.startX, reverse.startY]);
        const a = labelBox(forward);
        const b = labelBox(reverse);
        assert.ok(a.right < b.left || b.right < a.left || a.bottom < b.top || b.bottom < a.top,
          "reciprocal label rectangles overlap");
        for (const box of [a, b]) {
          for (const node of layout.nodes) {
            assert.ok(box.right < node.x || box.left > node.x + node.width ||
              box.bottom < node.y || box.top > node.y + node.height,
              "reciprocal label hidden under a node");
          }
        }
        assertContained(layout);
        const svg = renderSvg(spec);
        assert.ok(svg.includes(`path="${forward.pathD}"`));
        assert.ok(svg.includes(`path="${reverse.pathD}"`));
        assert.equal(validateSvg(svg).githubSafe, true);
      });
    }
  }


  for (const direction of ["LR", "TB"]) {
    for (const curve of ["smooth", "ortho", "straight"]) {
      it(`staggers ${direction} ${curve} labels on parallel reciprocal edges`, () => {
        const { spec, errors } = parseDiagram(`
title: Parallel requests
direction: ${direction}
node a "A"
node b "B"
a -> b "one" curve=${curve}
a -> b "two" curve=${curve}
b -> a "three" curve=${curve}
`);
        assert.deepEqual(errors, []);
        const layout = layoutDiagram(spec);
        const [one, two] = layout.edges;
        assert.notEqual(one.pathD, two.pathD, "parallel paths overlap");
        assert.ok(Math.abs(one.labelY - two.labelY) >= 22,
          `label separation is only ${Math.abs(one.labelY - two.labelY)}px`);
        const boxes = layout.edges.map(labelBox);
        if (direction === "TB") {
          for (const [i, edge] of layout.edges.entries()) {
            const pathX = (edge.startX + edge.endX) / 2;
            assert.ok(boxes[i].left <= pathX && pathX <= boxes[i].right,
              "vertical label moved away from its path");
          }
        }
        for (let i = 0; i < boxes.length; i++) {
          for (const other of boxes.slice(i + 1)) {
            const box = boxes[i];
            assert.ok(box.right + 2 <= other.left || other.right + 2 <= box.left ||
              box.bottom + 2 <= other.top || other.bottom + 2 <= box.top,
              "parallel reciprocal label rectangles overlap");
          }
          for (const node of layout.nodes) {
            const box = boxes[i];
            assert.ok(box.right < node.x || box.left > node.x + node.width ||
              box.bottom < node.y || box.top > node.y + node.height, "label hidden under a node");
          }
        }
        assertContained(layout);
        assert.equal(validateSvg(renderSvg(spec)).githubSafe, true);
      });
    }

    it(`reserves bounds for more parallel labels in both directions in ${direction}`, () => {
      const { spec, errors } = parseDiagram(`
title: Several parallel requests
direction: ${direction}
node a "A"
node b "B"
a -> b "first long request label" curve=ortho
b -> a "response" curve=smooth
a -> b "second" curve=straight
a -> b "third much longer request label" curve=smooth
b -> a "additional long response" curve=ortho
`);
      assert.deepEqual(errors, []);
      const layout = layoutDiagram(spec);
      const boxes = layout.edges.map(labelBox);
      for (let i = 0; i < boxes.length; i++) {
        if (direction === "TB") {
          const edge = layout.edges[i];
          const pathX = (edge.startX + edge.endX) / 2;
          assert.ok(boxes[i].left <= pathX && pathX <= boxes[i].right,
            "vertical label moved away from its path");
        }
        for (const other of boxes.slice(i + 1)) {
          const box = boxes[i];
          assert.ok(box.right + 2 <= other.left || other.right + 2 <= box.left ||
            box.bottom + 2 <= other.top || other.bottom + 2 <= box.top,
            "parallel reciprocal label rectangles overlap");
        }
      }
      assertContained(layout);
      assert.equal(validateSvg(renderSvg(spec)).githubSafe, true);
    });
  }

  it("stacks reciprocal labels sideways when pinned vertical cards have little gap", () => {
    const { spec, errors } = parseDiagram(`
title: Pinned parallel edges
direction: TB
node a "A" x=48 y=108
node b "B" x=48 y=214
a -> b "one"
a -> b "two"
a -> b "three"
b -> a "four"
`);
    assert.deepEqual(errors, []);
    const layout = layoutDiagram(spec);
    assert.equal(layout.nodes[1].y - layout.nodes[0].y, 106, "pinned spacing changed");
    const boxes = layout.edges.map(labelBox);
    for (let i = 0; i < boxes.length; i++) {
      for (const other of boxes.slice(i + 1)) {
        const box = boxes[i];
        assert.ok(box.right + 2 <= other.left || other.right + 2 <= box.left ||
          box.bottom + 2 <= other.top || other.bottom + 2 <= box.top,
          "parallel reciprocal label rectangles overlap");
      }
    }
    assertContained(layout);
  });

  it("sets separate orthogonal middle bends for diagonal reciprocal edges", () => {
    for (const direction of ["LR", "TB"]) {
      const positions = direction === "LR" ? "x=480 y=210" : "x=130 y=380";
      const { spec, errors } = parseDiagram(`
title: Diagonal
direction: ${direction}
node a "A" x=48 y=108
node b "B" ${positions}
a -> b "request" curve=ortho
b -> a "response" curve=ortho
`);
      assert.deepEqual(errors, []);
      const layout = layoutDiagram(spec);
      const [a, b] = layout.edges.map((e) => pathPoints(e.pathD));
      const axis = direction === "LR" ? 0 : 1;
      assert.notEqual(a[1][axis], b[1][axis], "overlapping middle bend");
      assert.equal(a[1][axis], a[2][axis]);
      assert.equal(b[1][axis], b[2][axis]);
      assertContained(layout);
    }
  });

  it("leaves room for multiple self-loop labels before another automatic cross-axis slot", () => {
    for (const direction of ["LR", "TB"]) {
      const { spec, errors } = parseDiagram(`
title: Nested loops
direction: ${direction}
node a "A"
node b "B"
a -> a "first retry" curve=smooth
a -> a "second retry" curve=ortho
`);
      assert.deepEqual(errors, []);
      const layout = layoutDiagram(spec);
      const [first, second] = layout.edges.map(labelBox);
      const neighbor = layout.nodes[1];
      if (direction === "LR") {
        assert.ok(first.bottom < second.top);
        assert.ok(second.bottom < neighbor.y);
      } else {
        assert.ok(first.right < second.left);
        assert.ok(second.right < neighbor.x);
      }
      assertContained(layout);
    }
  });

  it("keeps ordinary edges and isolated bidirectional arrows on the existing route", () => {
    const { spec } = parseDiagram(`
node a "A"
node b "B"
a <-> b "request" curve=smooth
`);
    const { width, height, edges: [edge] } = layoutDiagram(spec);
    assert.deepEqual([width, height], [616, 284]);
    assert.equal(edge.pathD, "M 252 74 C 304 74, 312 74, 364 74");
    assert.equal(edge.reversePathD, "M 364 74 C 312 74, 304 74, 252 74");
    assert.deepEqual([edge.labelX, edge.labelY], [308, 74]);
  });

  it("supports top-to-bottom (TB) layout direction", () => {
    const { spec } = parseDiagram(`
direction: TB
node top "Top"
node mid "Mid"
node bot "Bottom"
top -> mid
mid -> bot
`);
    const layout = layoutDiagram(spec);
    const yTop = layout.nodes.find((n) => n.node.id === "top")!.y;
    const yMid = layout.nodes.find((n) => n.node.id === "mid")!.y;
    const yBot = layout.nodes.find((n) => n.node.id === "bot")!.y;
    assert.ok(yTop < yMid && yMid < yBot);
  });
});

describe("renderSvg & validateSvg", () => {
  it("routes the original question and retrieved context to the RAG model before streaming", () => {
    const rag = getTemplateById("rag");
    assert.ok(rag);
    const { spec } = parseDiagram(rag.source);
    const inputs = spec.edges.filter((edge) => edge.to === "llm").map((edge) => edge.from);
    assert.deepEqual(inputs.sort(), ["api", "retrieve"]);
    assert.ok(spec.edges.some((edge) => edge.from === "llm" && edge.to === "stream"));
    assert.ok(spec.edges.some((edge) => edge.from === "stream" && edge.to === "client"));
  });

  it("compiles all built-in templates into GitHub-CSP-safe zero-JS animated SVGs", () => {
    for (const tpl of TEMPLATES) {
      const { svg, errors, validation } = compileDiagram(tpl.source);
      assert.equal(errors.length, 0, `Template "${tpl.id}" had parse errors`);
      assert.equal(validation.valid, true, `Template "${tpl.id}" failed SVG validation`);
      assert.equal(validation.githubSafe, true, `Template "${tpl.id}" failed GitHub CSP check`);
      assert.ok(svg.includes("prefers-reduced-motion"), `Template "${tpl.id}" missing reduced-motion rule`);
      assert.ok(!/<script/i.test(svg), `Template "${tpl.id}" must not contain <script>`);
    }
  });

  for (const { theme, mode, background, foreground } of [
    { theme: "catppuccin", mode: "dark", background: "#1e1e2e", foreground: "#cdd6f4" },
    { theme: "nord", mode: "dark", background: "#2e3440", foreground: "#eceff4" },
    { theme: "gruvbox", mode: "dark", background: "#282828", foreground: "#ebdbb2" },
    { theme: "solarized", mode: "light", background: "#fdf6e3", foreground: "#073642" },
    { theme: "dracula", mode: "dark", background: "#282a36", foreground: "#f8f8f2" },
    { theme: "tokyo-night", mode: "dark", background: "#1a1b26", foreground: "#c0caf5" },
  ]) {
    it(`compiles a GitHub-CSP-safe diagram with the ${theme} palette`, () => {
      const source = `
theme: ${theme}
node a "Client"
node b "Server"
a -> b
`;
      const { spec, errors } = parseDiagram(source);
      assert.deepEqual(errors, []);
      assert.equal(spec.theme, theme);

      const { svg, validation } = compileDiagram(source);
      assert.ok(svg.includes(`--wp-bg: ${background};`));
      assert.ok(svg.includes(`--wp-text: ${foreground};`));
      assert.ok(svg.includes(`color-scheme: ${mode};`));
      assert.equal(validation.valid, true);
      assert.equal(validation.githubSafe, true);
    });
  }

  it("embeds dark-mode media query for theme: auto and escapes XML special chars", () => {
    const { spec } = parseDiagram(`
title: Auth <OAuth2> & "PKCE"
theme: auto
node a "A & B" sub="1 < 2"
node b "C"
a -> b "x & y"
`);
    const svg = renderSvg(spec);
    assert.ok(svg.includes("@media (prefers-color-scheme: dark)"));
    assert.ok(svg.includes("Auth &lt;OAuth2&gt; &amp; &quot;PKCE&quot;"));
    assert.equal(validateSvg(svg).githubSafe, true);
  });

  it("flags unsafe SVGs containing scripts, event handlers, or external URLs", () => {
    const badSvg = `<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script><rect onclick="x()" /><image href="https://evil.test/a.png" /></svg>`;
    const res = validateSvg(badSvg);
    assert.equal(res.valid, false);
    assert.equal(res.githubSafe, false);
    const codes = new Set(res.issues.map((i) => i.code));
    assert.ok(codes.has("script-tag"));
    assert.ok(codes.has("inline-event-handler"));
    assert.ok(codes.has("external-asset-url"));
  });
});

function studioToken(html: string): string {
  const token = html.match(/"apiToken":"([0-9a-f]{64})"/)?.[1];
  assert.ok(token, "Studio HTML is missing the session token");
  return token;
}

/** node:http instead of fetch, so tests can forge Host and Origin. */
function rawRequest(
  url: string,
  method: string,
  headers: Record<string, string>,
  body?: string
): Promise<number> {
  return new Promise((resolve, reject) => {
    const req = http.request(url, { method, headers }, (res) => {
      res.resume();
      res.on("end", () => resolve(res.statusCode ?? 0));
    });
    req.on("error", reject);
    req.end(body);
  });
}

describe("Studio HTTP server", () => {
  it("only lets its own page write to disk (CSRF / DNS rebinding)", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wp-studio-"));
    const filePath = path.join(dir, "diagram.wp");
    fs.writeFileSync(filePath, "original", "utf8");
    const studio = await startStudioServer({ port: 0, version: "0.1.0", filePath });
    try {
      const token = studioToken(await (await fetch(studio.url)).text());
      const valid = {
        Origin: studio.url,
        "Content-Type": "application/json; charset=utf-8",
        "X-Wirepulse-Token": token,
      };
      const save = (headers: Record<string, string>) =>
        rawRequest(`${studio.url}/api/save`, "POST", headers, JSON.stringify({ source: "changed" }));

      const { "X-Wirepulse-Token": _, ...noToken } = valid;
      const attacks: Array<[string, Record<string, string>]> = [
        ["foreign Origin", { ...valid, Origin: "https://evil.test" }],
        ["opaque Origin", { ...valid, Origin: "null" }],
        ["text/plain", { ...valid, "Content-Type": "text/plain" }],
        ["form post", { ...valid, "Content-Type": "application/x-www-form-urlencoded" }],
        ["no token", noToken],
        ["wrong token", { ...valid, "X-Wirepulse-Token": "0".repeat(64) }],
        ["rebound Host", { ...valid, Host: "evil.test", Origin: "http://evil.test" }],
      ];
      for (const [name, headers] of attacks) {
        assert.equal(await save(headers), 403, name);
        assert.equal(fs.readFileSync(filePath, "utf8"), "original", name);
      }
      // The page itself must not be readable through a rebound name, or the token leaks.
      assert.equal(await rawRequest(studio.url, "GET", { Host: "evil.test" }), 403);

      assert.equal(await save(valid), 200);
      assert.equal(fs.readFileSync(filePath, "utf8"), "changed");
    } finally {
      await studio.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("serves studio HTML and responds cleanly to /api/health, /api/render, and /api/move-node", async () => {
    const studio = await startStudioServer({ port: 0, version: "0.1.0" });
    try {
      const htmlRes = await fetch(studio.url);
      assert.equal(htmlRes.status, 200);
      const html = await htmlRes.text();
      assert.ok(html.includes("wirepulse studio"));
      assert.ok(html.includes("e.key === 'Escape'"));
      assert.ok(html.includes("(e.metaKey || e.ctrlKey) && e.key === 'Enter'"));

      const healthRes = await fetch(`${studio.url}/api/health`);
      const health = (await healthRes.json()) as { ok: boolean };
      assert.equal(health.ok, true);

      const headers = {
        "Content-Type": "application/json",
        "X-Wirepulse-Token": studioToken(html),
      };

      const renderRes = await fetch(`${studio.url}/api/render`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          source: TEMPLATES[0].source,
          previewMode: "dark",
        }),
      });
      const renderData = (await renderRes.json()) as {
        svg: string;
        validation: { githubSafe: boolean };
        nodeCount: number;
      };
      assert.equal(renderRes.status, 200);
      assert.equal(renderData.validation.githubSafe, true);
      assert.ok(renderData.nodeCount >= 5);
      assert.ok(renderData.svg.startsWith("<svg"));

      const moveRes = await fetch(`${studio.url}/api/move-node`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          source: TEMPLATES[0].source,
          nodeId: "agent",
          col: 2,
          row: 1,
        }),
      });
      const moveData = (await moveRes.json()) as { source: string };
      assert.ok(moveData.source.includes("col=2 row=1"));
    } finally {
      await studio.close();
    }
  });
});

describe("Mermaid importer", () => {
  it("detects and converts Mermaid flowcharts with subgraphs, shapes, and smart icons/colors", () => {
    const mmd = `
flowchart LR
  subgraph Backend
    GW[API Gateway]
    Cache[(Redis Cache)]
    DB[(PostgreSQL)]
    Queue[Kafka Bus]
  end
  Web[Web App] -->|HTTPS| GW
  GW -.->|lookup| Cache
  GW -->|write| DB
  GW ==>|event| Queue
`;
    assert.equal(isMermaidSource(mmd), true);
    assert.equal(isMermaidSource("title: Wirepulse\nnode a \"A\""), false);

    const wp = convertMermaidToWirepulse(mmd, { title: "Orders" });
    assert.ok(wp.includes("title: Orders"));
    assert.ok(wp.includes('group Backend "Backend"'));
    assert.ok(wp.includes("icon=shield"));
    assert.ok(wp.includes("icon=bolt"));
    assert.ok(wp.includes("icon=database"));
    assert.ok(wp.includes("icon=queue"));
    assert.ok(wp.includes("flow=dash"));
    assert.ok(wp.includes("flow=pulse"));

    // Auto-compile raw Mermaid directly via compileDiagram
    const compiled = compileDiagram(mmd);
    assert.equal(compiled.errors.length, 0);
    assert.equal(compiled.validation.githubSafe, true);
    assert.ok(compiled.svg.includes("API Gateway"));
  });
});

describe("Repo analyzer", () => {
  it("parses owner/repo and full GitHub URLs accurately", () => {
    assert.deepEqual(parseGitHubRepoRef("Rynia/wirepulse"), { owner: "Rynia", repo: "wirepulse" });
    assert.deepEqual(parseGitHubRepoRef("https://github.com/Rynia/wirepulse.git"), {
      owner: "Rynia",
      repo: "wirepulse",
    });
    assert.equal(parseGitHubRepoRef("not-a-repo"), null);
  });

  it("does not treat file names like broadcast or Toast as parser files", () => {
    const wp = generateWirepulseFromSnapshot({
      name: "shop",
      files: ["src/broadcast.ts", "src/components/Toast.tsx", "src/LastSeen.tsx", "src/fastapi_app.py", "src/renderRow.ts"],
      packageJson: { name: "shop", dependencies: { react: "1" } },
    });

    assert.ok(wp.includes("shop Core"));
    assert.ok(!wp.includes("DSL / AST Parser"));
    assert.ok(!wp.includes("Compiler Engine"));
  });

  it("still detects parser and lexer files, including ast modules", () => {
    const cases = [
      ["src/ast.ts", "src/render.ts"],
      ["src/ast/index.ts", "src/render.ts"],
      ["src/json-ast.ts", "src/render.ts"],
      ["src/parser.ts", "src/renderer.ts"],
      ["src/lexer.ts", "src/renderer.ts"],
    ];
    for (const files of cases) {
      const wp = generateWirepulseFromSnapshot({ name: "p", files, packageJson: { name: "p", dependencies: {} } });
      assert.ok(wp.includes("DSL / AST Parser"), files.join(", "));
    }
  });

  it("generates a GitHub-CSP-safe animated architecture SVG from a repo snapshot", () => {
    const wp = generateWirepulseFromSnapshot({
      name: "acme-saas",
      description: "Fullstack AI SaaS platform",
      files: [".github/workflows/ci.yml", "Dockerfile", "src/index.ts"],
      packageJson: {
        name: "acme-saas",
        dependencies: {
          next: "^15.0.0",
          express: "^5.0.0",
          "@anthropic-ai/sdk": "^0.30.0",
          prisma: "^6.0.0",
          redis: "^4.7.0",
        },
      },
    });

    assert.ok(wp.includes("Next.js App"));
    assert.ok(wp.includes("Express API"));
    assert.ok(wp.includes("AI / LLM Engine"));
    assert.ok(wp.includes("PostgreSQL"));
    assert.ok(wp.includes("Redis Cache"));

    const compiled = compileDiagram(wp);
    assert.equal(compiled.errors.length, 0);
    assert.equal(compiled.validation.githubSafe, true);
  });
});

describe("CLI end-to-end", () => {
  it("checks an SVG against supplied or embedded source without rewriting it", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wirepulse-check-"));
    const wp = path.join(dir, "diagram.wp");
    const svg = path.join(dir, "diagram.svg");
    const cli = (...args: string[]) => spawnSync(process.execPath, [path.resolve("dist/cli.js"), ...args], { encoding: "utf8" });
    try {
      assert.equal(cli("init", wp).status, 0);
      assert.equal(cli("build", wp, "-o", svg, "--no-grid").status, 0);
      assert.equal(cli("check", svg, "--no-grid").status, 0);
      assert.equal(cli("check", wp, svg, "--no-grid").status, 0);
      const original = fs.readFileSync(svg, "utf8");
      fs.appendFileSync(wp, "\nnode extra \"Extra\"\n");
      const stale = cli("check", wp, svg, "--no-grid");
      assert.equal(stale.status, 1);
      assert.match(stale.stderr, /out of sync/);
      assert.equal(fs.readFileSync(svg, "utf8"), original);
      fs.writeFileSync(svg, original.replace(/<!-- wirepulse:source:base64 [^>]*-->/, ""));
      assert.match(cli("check", svg).stderr, /no embedded source/);
      fs.writeFileSync(svg, original.replace('xmlns=', 'data-namespace='));
      assert.match(cli("check", svg).stderr, /failed SVG validation: missing-xmlns/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("initializes a FastAPI stack with its proxy, data stores and worker", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wirepulse-fastapi-"));
    try {
      const file = path.join(dir, "fastapi.wp");
      const cli = path.resolve(process.cwd(), "dist", "cli.js");
      execFileSync(process.execPath, [cli, "init", file, "--template", "fastapi"]);
      const source = fs.readFileSync(file, "utf8");
      for (const label of ["Nginx", "FastAPI", "PostgreSQL", "Redis", "Celery Worker"]) {
        assert.ok(source.includes(label), `Missing ${label}`);
      }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("runs init, import, build, build --light-dark, and validate successfully", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "wirepulse-cli-"));
    const cliPath = path.resolve(process.cwd(), "dist", "cli.js");
    const wpFile = path.join(tmpDir, "arch.wp");
    const svgFile = path.join(tmpDir, "arch.svg");
    const mmdFile = path.join(tmpDir, "legacy.mmd");
    const importedWp = path.join(tmpDir, "legacy.wp");

    try {
      execFileSync(process.execPath, [cliPath, "init", wpFile, "--template", "microservices-kafka"], {
        stdio: "pipe",
      });
      assert.ok(fs.existsSync(wpFile));

      fs.writeFileSync(mmdFile, "flowchart LR\n  A[Client] -->|HTTP| B[(Postgres)]\n", "utf8");
      execFileSync(process.execPath, [cliPath, "import", mmdFile, "-o", importedWp], {
        stdio: "pipe",
      });
      assert.ok(fs.existsSync(importedWp));
      assert.ok(fs.readFileSync(importedWp, "utf8").includes("icon=database"));

      execFileSync(process.execPath, [cliPath, "build", wpFile, "-o", svgFile], {
        stdio: "pipe",
      });
      assert.ok(fs.existsSync(svgFile));

      execFileSync(process.execPath, [cliPath, "validate", svgFile], {
        stdio: "pipe",
      });

      execFileSync(process.execPath, [cliPath, "build", wpFile, "-o", svgFile, "--light-dark"], {
        stdio: "pipe",
      });
      assert.ok(fs.existsSync(path.join(tmpDir, "arch-light.svg")));
      assert.ok(fs.existsSync(path.join(tmpDir, "arch-dark.svg")));

      const extractedWp = path.join(tmpDir, "extracted.wp");
      execFileSync(process.execPath, [cliPath, "extract", svgFile, "-o", extractedWp], {
        stdio: "pipe",
      });
      assert.ok(fs.readFileSync(extractedWp, "utf8").includes("title: High-Throughput Order Architecture"));

      const repoSvg = path.join(tmpDir, "self-repo.svg");
      execFileSync(process.execPath, [cliPath, "repo", process.cwd(), "-o", repoSvg], {
        stdio: "pipe",
      });
      assert.ok(fs.existsSync(repoSvg));
      assert.equal(validateSvg(fs.readFileSync(repoSvg, "utf8")).githubSafe, true);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

describe("Self-contained SVGs & MCP server (v0.4.0)", () => {
  it("embeds and extracts original .wp source inside GitHub-CSP-safe SVGs", () => {
    const src = 'title: Zero Rot\nnode a "Client" icon=browser\nnode b "API" icon=server\na -> b "HTTPS" flow=packet\n';
    const res = compileDiagram(src);
    assert.equal(res.validation.githubSafe, true);
    const extracted = extractSourceFromSvg(res.svg);
    assert.equal(extracted, src);
    assert.equal(extractSourceFromSvg("<svg></svg>"), null);
  });

  it("handles MCP JSON-RPC initialize, tools/list, compile_diagram, and extract_source", () => {
    const initRes = handleMcpRequest({ jsonrpc: "2.0", id: 1, method: "initialize" });
    assert.ok(initRes && initRes.result);

    const listRes = handleMcpRequest({ jsonrpc: "2.0", id: 2, method: "tools/list" });
    const tools = (listRes?.result as { tools: Array<{ name: string }> }).tools;
    assert.ok(tools.some((t) => t.name === "compile_diagram"));
    assert.ok(tools.some((t) => t.name === "extract_source"));

    const compileRes = handleMcpRequest({
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: {
        name: "compile_diagram",
        arguments: { source: 'title: MCP Test\nnode a "A"\nnode b "B"\na -> b\n' },
      },
    });
    const svgText = (compileRes?.result as { content: Array<{ text: string }> }).content[0].text;
    assert.ok(svgText.includes("<svg"));

    const extractRes = handleMcpRequest({
      jsonrpc: "2.0",
      id: 4,
      method: "tools/call",
      params: { name: "extract_source", arguments: { svg: svgText } },
    });
    const wpText = (extractRes?.result as { content: Array<{ text: string }> }).content[0].text;
    assert.ok(wpText.includes("title: MCP Test"));
  });

  it("returns isError and skips writing outPath when compile_diagram hits parse errors", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "wp-mcp-err-"));
    const outFile = path.join(tmpDir, "should-not-exist.svg");
    try {
      const res = handleMcpRequest({
        jsonrpc: "2.0",
        id: 5,
        method: "tools/call",
        params: {
          name: "compile_diagram",
          arguments: { source: "not valid syntax line\n", outPath: outFile },
        },
      });
      const result = res?.result as { isError?: boolean; content: Array<{ text: string }> };
      assert.equal(result.isError, true);
      assert.ok(result.content[0].text.includes("Line 1:"));
      assert.equal(fs.existsSync(outFile), false);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("handles MCP get_template for a valid ID and an unknown ID", () => {
    const listRes = handleMcpRequest({ jsonrpc: "2.0", id: 6, method: "tools/list" });
    const tools = (listRes?.result as { tools: Array<{ name: string }> }).tools;
    assert.ok(tools.some((t) => t.name === "get_template"));

    const okRes = handleMcpRequest({
      jsonrpc: "2.0",
      id: 7,
      method: "tools/call",
      params: { name: "get_template", arguments: { id: TEMPLATES[0].id } },
    });
    const okResult = okRes?.result as { isError?: boolean; content: Array<{ text: string }> };
    assert.equal(okResult.isError, undefined);
    assert.equal(okResult.content[0].text, TEMPLATES[0].source);

    const missingRes = handleMcpRequest({
      jsonrpc: "2.0",
      id: 8,
      method: "tools/call",
      params: { name: "get_template", arguments: { id: "does-not-exist" } },
    });
    const missingResult = missingRes?.result as { isError?: boolean; content: Array<{ text: string }> };
    assert.equal(missingResult.isError, true);
    assert.ok(missingResult.content[0].text.includes("does-not-exist"));
    assert.ok(missingResult.content[0].text.includes(TEMPLATES[0].id));
  });

  it("reports tool IO errors with request id, returns -32700 only for bad JSON, -32600 for non-requests, and keeps serving", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "wp-mcp-io-"));
    try {
      const input = [
        "{bad json",
        "null",
        "42",
        "{}",
        JSON.stringify({
          jsonrpc: "2.0",
          id: 7,
          method: "tools/call",
          params: { name: "compile_diagram", arguments: { source: "a -> b", outPath: tmpDir } },
        }),
        JSON.stringify({
          jsonrpc: "2.0",
          id: 8,
          method: "tools/call",
          params: { name: "extract_source", arguments: { filePath: tmpDir } },
        }),
        JSON.stringify({ jsonrpc: "2.0", id: 9, method: "tools/list" }),
      ].join("\n") + "\n";

      const cliPath = path.resolve("dist", "cli.js");
      const proc = spawnSync(process.execPath, [cliPath, "mcp"], {
        input,
        encoding: "utf8",
      });
      assert.equal(proc.status, 0, proc.stderr);

      const responses = proc.stdout
        .trim()
        .split(/\r?\n/)
        .map((line) => JSON.parse(line) as {
          id: number | null;
          error?: { code: number; message: string };
          result?: { isError?: boolean; content?: Array<{ text: string }>; tools?: Array<{ name: string }> };
        });

      assert.equal(responses.length, 7);

      // Malformed JSON -> -32700 Parse error
      assert.equal(responses[0].id, null);
      assert.equal(responses[0].error?.code, -32700);

      // Valid JSON that is not a request object -> -32600 Invalid Request
      for (const idx of [1, 2, 3]) {
        assert.equal(responses[idx].id, null);
        assert.equal(responses[idx].error?.code, -32600);
      }

      // compile_diagram write failure (outPath is a directory) -> isError with id 7
      assert.equal(responses[4].id, 7);
      assert.equal(responses[4].error, undefined);
      assert.equal(responses[4].result?.isError, true);
      assert.match(responses[4].result?.content?.[0].text ?? "", /Error:/);

      // extract_source read failure (filePath is a directory) -> isError with id 8
      assert.equal(responses[5].id, 8);
      assert.equal(responses[5].error, undefined);
      assert.equal(responses[5].result?.isError, true);
      assert.match(responses[5].result?.content?.[0].text ?? "", /Error:/);

      // Server continues handling requests after all failures
      assert.equal(responses[6].id, 9);
      assert.ok((responses[6].result?.tools?.length ?? 0) > 0);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

describe("Docker Compose importer & stack-card preset (v0.5.0)", () => {
  it("detects and converts Docker Compose YAML into a GitHub-CSP-safe animated SVG", () => {
    const compose = `
services:
  gateway:
    image: nginx:alpine
    ports:
      - "8080:80"
    depends_on:
      - api
  api:
    image: python:3.12-slim
    ports:
      - "8000:8000"
    depends_on:
      db:
        condition: service_healthy
      cache:
        condition: service_started
  cache:
    image: redis:7-alpine
  db:
    image: postgres:16-alpine
`;
    assert.equal(isDockerComposeSource(compose), true);
    assert.equal(isDockerComposeSource("flowchart LR\n  A --> B"), false);

    const services = parseDockerCompose(compose);
    const apiSvc = services.find((s) => s.name === "api")!;
    assert.deepEqual(apiSvc.dependsOn, ["db", "cache"]);

    const wp = convertComposeToWirepulse(compose, { title: "Demo Stack" });
    assert.ok(wp.includes("title: Demo Stack"));
    assert.ok(wp.includes("node gateway"));
    assert.ok(wp.includes("node db"));
    assert.ok(wp.includes("api -> db"));
    assert.ok(wp.includes("api -> cache"));
    assert.ok(!wp.includes("condition"));
    assert.ok(!wp.includes("restart"));

    const compiled = compileDiagram(wp);
    assert.equal(compiled.errors.length, 0);
    assert.equal(compiled.validation.githubSafe, true);
  });

  it("does not fabricate edges when Docker Compose services omit depends_on", () => {
    const compose = `
services:
  postgres:
    image: postgres:16
  redis:
    image: redis:7
  worker:
    image: node:22
`;
    const wp = convertComposeToWirepulse(compose);
    assert.ok(!wp.includes("->"));
    const compiled = compileDiagram(wp);
    assert.equal(compiled.errors.length, 0);
    assert.equal(compiled.validation.githubSafe, true);
  });

  it("parses host-IP short bindings, protocols, and long-syntax port objects", () => {
    const compose = `
services:
  proxy:
    image: nginx:1.27-alpine
    ports:
      - "127.0.0.1:8080:80"
      - "8443:443/tcp"
    depends_on:
      - api
  api:
    image: node:22-alpine
    ports:
      - target: 3000
        published: "3001"
        protocol: tcp
        mode: host
      - { target: 5432, published: "5432" }
  db:
    image: postgres:16-alpine
    ports:
      - target: 5432
        published: "5433"
        host_ip: 127.0.0.1
        protocol: tcp
  ipv6_edge:
    image: caddy:2-alpine
    ports:
      - "[::1]:9090:90"
`;
    const services = parseDockerCompose(compose);
    assert.deepEqual(
      services.map((s) => s.name),
      ["proxy", "api", "db", "ipv6_edge"]
    );
    assert.deepEqual(services[0].ports, ["127.0.0.1:8080:80", "8443:443/tcp"]);
    assert.deepEqual(services[1].ports, ["3001:3000/tcp", "5432:5432"]);
    assert.deepEqual(services[2].ports, ["127.0.0.1:5433:5432/tcp"]);
    assert.deepEqual(services[3].ports, ["[::1]:9090:90"]);

    const wp = convertComposeToWirepulse(compose);
    assert.ok(wp.includes('node proxy "proxy"'));
    assert.ok(wp.includes('badge=":8080"'));
    assert.ok(wp.includes('badge=":3001"'));
    assert.ok(wp.includes('badge=":5433"'));
    assert.ok(wp.includes('badge=":9090"'));
    assert.ok(wp.includes('proxy -> api "depends_on"'));
    assert.ok(!wp.includes("api -> db"));
    assert.ok(!wp.includes("target:"));
    assert.ok(!wp.includes("published:"));

    const compiled = compileDiagram(wp);
    assert.equal(compiled.errors.length, 0);
    assert.equal(compiled.validation.githubSafe, true);
  });

  it("keeps named volume and network metadata without inventing dependencies", () => {
    const compose = `
services:
  db:
    image: postgres:16
    ports:
      - "5432:5432"
    volumes:
      - pgdata:/var/lib/postgresql/data
      - type: volume
        source: backups
        target: /backups
        volume:
          nocopy: true
      - type: bind
        source: ./private
        target: /private
    networks:
      backend:
        aliases:
          - database
  api:
    image: node:22
    networks: [backend, frontend]
    volumes:
      - { type: volume, source: cache, target: /cache }
  other:
    image: nginx
    build:
      networks:
        - build-only
    networks:
    - frontend
    volumes: [webdata:/web, ./private:/private]
volumes:
  pgdata:
  backups:
  cache:
networks:
  backend:
  frontend:
`;
    const services = parseDockerCompose(compose);
    assert.deepEqual(services.map(s => s.name), ["db", "api", "other"]);
    assert.deepEqual(services[0].volumes, ["pgdata", "backups"]);
    assert.deepEqual(services[0].networks, ["backend"]);
    assert.deepEqual(services[1].volumes, ["cache"]);
    assert.deepEqual(services[1].networks, ["backend", "frontend"]);
    assert.deepEqual(services[2].networks, ["frontend"]);
    assert.deepEqual(services[2].volumes, ["webdata"]);
    const wp = convertComposeToWirepulse(compose);
    assert.match(wp, /badge=":5432 · 2 vol · backend"/);
    assert.match(wp, /badge="1 vol · backend,frontend"/);
    assert.ok(!wp.includes("->"));
    assert.ok(!wp.includes("private"));
    const compiled = compileDiagram(wp);
    assert.equal(compiled.errors.length, 0);
    assert.equal(compiled.validation.githubSafe, true);
  });

  it("generates a compact profile stack-card preset from a repo snapshot", () => {
    const wp = generateWirepulseFromSnapshot(
      {
        name: "my-stack",
        description: "Full-stack TypeScript app",
        files: ["package.json", ".github/workflows/ci.yml", "Dockerfile"],
        packageJson: {
          name: "my-stack",
          dependencies: { next: "15.0.0", pg: "8.0.0", redis: "4.0.0", openai: "4.0.0" },
        },
      },
      { preset: "stack-card" }
    );
    assert.ok(wp.includes("title: my-stack — Tech Stack"));
    assert.ok(wp.includes('group stack "Stack Overview"'));
    const compiled = compileDiagram(wp);
    assert.equal(compiled.errors.length, 0);
    assert.equal(compiled.validation.githubSafe, true);
  });
});

describe("text metrics & dynamic node sizing", () => {
  const single = (label: string, extra = "") => {
    const { spec } = parseDiagram(`node a "${label}" ${extra}`);
    return { node: layoutDiagram(spec).nodes[0], svg: renderSvg(spec) };
  };

  it("keeps the previous geometry for short labels", () => {
    const { node, svg } = single("API", 'sub="Node"');
    assert.equal(node.width, 204);
    assert.equal(node.height, 76);
    assert.equal(node.titleLines?.length, 1);
    assert.ok(svg.includes(`y="${node.y + 34}" class="wp-node-title"`));
    assert.ok(svg.includes(`y="${node.y + 52}" class="wp-node-sub"`));
    assert.ok(svg.includes(`y="${node.y + 17}" width="40"`));
    assert.ok(single("API").svg.includes(`y="${node.y + 43}" class="wp-node-title"`));
  });

  it("widens the card for a medium title without truncating it", () => {
    const { node } = single("Authentication Service");
    assert.ok(node.width > 204 && node.width <= 280);
    assert.deepEqual(node.titleLines, ["Authentication Service"]);
    assert.equal(node.height, 76);
  });

  it("wraps a long title onto two lines at a hyphen", () => {
    const { node, svg } = single("payments-reconciliation-worker");
    assert.equal(node.width, 280);
    assert.equal(node.height, 93);
    assert.deepEqual(node.titleLines, ["payments-reconciliation-", "worker"]);
    assert.ok(svg.includes(`y="${node.y + 39}" class="wp-node-title"`));
    assert.ok(svg.includes(`y="${node.y + 56}" class="wp-node-title"`));
    assert.ok(!svg.includes("<tspan"));
    assert.ok(!svg.includes("…"));
  });

  it("ellipsizes the second line of a very long title", () => {
    const { node } = single("extraordinarily verbose service name ".repeat(4).trim());
    assert.equal(node.width, 280);
    assert.equal(node.titleLines?.length, 2);
    assert.ok(node.titleLines![1].endsWith("…"));
  });

  it("wraps snake_case names at underscores", () => {
    const { node } = single("snake_case_very_long_service_name");
    assert.equal(node.titleLines?.length, 2);
    assert.ok(node.titleLines![0].endsWith("_"));
    assert.equal(node.titleLines!.join(""), "snake_case_very_long_service_name");
  });

  it("handles empty, unbreakable, and astral-plane text", () => {
    assert.deepEqual(wrapLabel("", 200, 13.5), [""]);
    const lines = wrapLabel("x".repeat(80), 200, 13.5);
    assert.equal(lines.length, 2);
    assert.ok(lines[1].endsWith("…"));
    const cut = truncateToWidth("🚀".repeat(30), 100, SUB_PX);
    assert.ok(cut.endsWith("…"));
    assert.ok(estimateTextWidth(cut, SUB_PX) <= 100);
    assert.equal(cut, `${"🚀".repeat(Array.from(cut).length - 1)}…`);
  });

  it("escapes XML after measuring the raw text", () => {
    const { svg } = single("A & B <Gateway>");
    assert.ok(svg.includes("&amp;"));
    assert.ok(svg.includes("&lt;"));
    assert.equal(validateSvg(svg).valid, true);
  });

  it("measures Turkish text deterministically", () => {
    const label = "Ödeme İşleyici ğüşıöç";
    const decomposed = measureNode({ label: label.normalize("NFD") });
    assert.equal(decomposed.width, measureNode({ label }).width);
    assert.equal(decomposed.height, 76);
    assert.equal(validateSvg(single(label).svg).valid, true);
  });

  it("spaces mixed-width LR columns and anchors groups and edges to real widths", () => {
    const { spec } = parseDiagram(`
group g "Core" color=cyan
node a "payments-reconciliation-worker" group=g
node b "DB"
a -> b
`);
    const layout = layoutDiagram(spec);
    const [a, b] = layout.nodes;
    assert.equal(a.width, 280);
    assert.equal(b.width, 204);
    assert.ok(a.x + a.width < b.x);
    assert.ok(layout.groups[0].x < a.x);
    assert.ok(layout.groups[0].x + layout.groups[0].width > a.x + a.width);
    assert.equal(layout.edges[0].startX, a.x + a.width);
  });

  it("reserves 12px for the pulse indicator", () => {
    const sublabel = "a sublabel that is far too long to fit inside one card";
    const plain = measureNode({ label: "A", sublabel });
    const pulsing = measureNode({ label: "A", sublabel, pulse: true });
    assert.equal(plain.width, 280);
    assert.equal(plain.subLine, truncateToWidth(sublabel, 200, SUB_PX));
    assert.equal(pulsing.subLine, truncateToWidth(sublabel, 188, SUB_PX));
  });

  it("publishes the grid pitch on the SVG root", () => {
    const { svg } = single("API");
    assert.match(svg, /^<svg [^>]*data-wp-step-x="316" data-wp-step-y="128"/);
    assert.equal(validateSvg(svg).valid, true);
  });

  it("handles empty diagrams without NaN or infinite grid steps", () => {
    const { spec } = parseDiagram(`title "Empty"`);
    const layout = layoutDiagram(spec);
    assert.equal(layout.stepX, 316);
    assert.equal(layout.stepY, 128);
    const svg = renderSvg(spec);
    assert.ok(!svg.includes("NaN") && !svg.includes("Infinity"));
    assert.match(svg, /^<svg [^>]*data-wp-step-x="316" data-wp-step-y="128"/);
    assert.equal(validateSvg(svg).valid, true);
  });

  it("spaces mixed-size TB rows and columns without overlap", () => {
    const { spec } = parseDiagram(`
direction: TB
node a "payments-reconciliation-worker"
node b "Authentication Service"
node c "DB"
a -> c
b -> c
`);
    const layout = layoutDiagram(spec);
    const [a, b, c] = layout.nodes;
    assert.equal(a.height, 93);
    assert.equal(a.width, 280);
    assert.ok(b.width > 204 && b.width <= 280);
    assert.ok(a.x + a.width < b.x || b.x + b.width < a.x);
    assert.ok(a.y + a.height < c.y);
    assert.ok(b.y + b.height < c.y);
    assert.equal(validateSvg(renderSvg(spec)).valid, true);
  });
});

describe("import warnings", () => {
  const lossyMermaid = [
    "%% comment",
    "flowchart LR",
    "",
    "  A[Web] --> B[API] %% trailing comment",
    "  classDef hot fill:#f00",
    "  A --o B",
    "  A --> B --> C",
  ].join("\n");

  it("reports skipped Mermaid lines without changing the output", () => {
    const { source, warnings } = convertMermaidWithWarnings(lossyMermaid);
    assert.equal(source, convertMermaidToWirepulse(lossyMermaid));
    assert.deepEqual(warnings.map((w) => w.line), [5, 6, 7]);
    assert.equal(warnings[0].source, "classDef hot fill:#f00");
    assert.match(warnings[2].message, /Chained/);
  });

  it("stays silent for clean Mermaid input", () => {
    const clean = [
      "%% comment",
      "graph TD",
      "",
      "subgraph data [Data]",
      "  db[(Postgres)]",
      "end",
      'A["a --> b"] -->|x --- y| db',
      "A -- reads --> db",
      "A & B -.-> db",
    ].join("\n");
    assert.deepEqual(convertMermaidWithWarnings(clean).warnings, []);
  });

  it("reports lossy Compose constructs with line numbers", () => {
    const compose = [
      "services:",
      "  api:",
      "    image: node",
      "    links:",
      "      - db",
      "    depends_on:",
      "      db:",
      "        condition: service_healthy",
      "      ghost:",
      "        condition: service_started",
      "  db:",
      "    image: postgres",
      '    ports: ["5432:5432"]',
    ].join("\n");
    const { source, warnings } = convertComposeWithWarnings(compose);
    assert.equal(source, convertComposeToWirepulse(compose));
    assert.deepEqual(warnings.map((w) => w.line), [4, 9, 13]);
  });

  it("stays silent for a clean Compose file", () => {
    const compose = [
      "version: '3'",
      "services:",
      "  api:",
      "    image: node",
      "    restart: always",
      "    environment:",
      "      - A=1",
      "    depends_on: [db]",
      "    networks: [back]",
      "  db:",
      "    image: postgres",
      "networks:",
      "  back:",
    ].join("\n");
    assert.equal(convertComposeWithWarnings(compose).warnings.length, 0);
  });

  it("CLI import prints warnings and honours --strict", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wirepulse-strict-"));
    const cli = (...args: string[]) =>
      spawnSync(process.execPath, [path.resolve("dist/cli.js"), ...args], { encoding: "utf8" });
    try {
      const lossy = path.join(dir, "lossy.mmd");
      const clean = path.join(dir, "clean.mmd");
      const out = path.join(dir, "out.wp");
      fs.writeFileSync(lossy, lossyMermaid, "utf8");
      fs.writeFileSync(clean, "flowchart LR\n  A --> B\n", "utf8");

      const loose = cli("import", lossy, "-o", out);
      assert.equal(loose.status, 0);
      assert.match(loose.stderr, /line 5/);
      assert.ok(fs.existsSync(out));

      fs.rmSync(out);
      const strict = cli("import", lossy, "-o", out, "--strict");
      assert.equal(strict.status, 1);
      assert.match(strict.stderr, /line 5/);
      assert.equal(fs.existsSync(out), false);

      const ok = cli("import", clean, "-o", out, "--strict");
      assert.equal(ok.status, 0);
      assert.equal(ok.stderr, "");
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("Monorepo workspaces (v0.6.0)", () => {
  const pkg = (dir: string, name: string, extra: Partial<WorkspacePackage> = {}): WorkspacePackage => ({ dir, name, ...extra });
  const nodeLines = (wp: string) => wp.split("\n").filter((l) => l.startsWith("node "));
  const clean = (wp: string) => {
    const compiled = compileDiagram(wp);
    assert.deepEqual(compiled.errors, []);
    assert.equal(validateSvg(compiled.svg).githubSafe, true);
  };

  /** Offline GitHub: `manifests` maps repo paths to file contents. */
  const fakeGitHub = (manifests: Record<string, string>, opts: { truncated?: boolean; status?: number } = {}) => {
    const calls: string[] = [];
    let active = 0;
    let peak = 0;
    const fetchImpl = (async (input: string | URL | Request) => {
      const url = String(input);
      calls.push(url);
      if (url.startsWith("https://api.github.com/")) {
        if (opts.status) return new Response("{}", { status: opts.status });
        if (!url.includes("/git/trees/")) return Response.json({ name: "mono", default_branch: "main" });
        const filler = Array.from({ length: 700 }, (_, i) => ({ path: `a-filler/f${i}.txt` }));
        const tree = [...filler, ...Object.keys(manifests).map((path) => ({ path }))];
        return Response.json({ tree, truncated: opts.truncated });
      }
      peak = Math.max(peak, ++active);
      await new Promise((resolve) => setTimeout(resolve, 1));
      active--;
      const body = manifests[url.split("/main/")[1]];
      return body === undefined ? new Response("", { status: 404 }) : new Response(body);
    }) as typeof fetch;
    return { fetchImpl, calls, peak: () => peak };
  };

  it("parses pnpm-workspace.yaml and matches globs", () => {
    const yaml = [
      "# root",
      "packages:",
      "  - 'apps/*' # apps",
      '  - "packages/**"',
      "",
      "  - !**/test/**",
      "catalog:",
      "  - ignored/*",
    ].join("\n");
    assert.deepEqual(parsePnpmWorkspaceYaml(yaml), ["apps/*", "packages/**", "!**/test/**"]);
    assert.deepEqual(parsePnpmWorkspaceYaml(`packages: [a, "b", 'c/*'] # x`), ["a", "b", "c/*"]);
    assert.deepEqual(parsePnpmWorkspaceYaml("catalog:\n  react: 1\n"), []);

    assert.equal(matchWorkspaceGlob("apps/*", "apps/web"), true);
    assert.equal(matchWorkspaceGlob("./apps/*/", "apps/web"), true);
    assert.equal(matchWorkspaceGlob("apps/*", "apps/web/sub"), false);
    assert.equal(matchWorkspaceGlob("packages/**", "packages"), true);
    assert.equal(matchWorkspaceGlob("packages/**", "packages/a/b"), true);
    assert.equal(matchWorkspaceGlob("pkg.s/*", "pkgxs/a"), false);

    const files = ["package.json", "apps/web/package.json", "packages/a/package.json", "packages/a/test/fx/package.json"];
    assert.deepEqual(discoverWorkspaceDirs(files, ["apps/*", "packages/**", "!**/test/**"]), ["apps/web", "packages/a"]);
  });

  it("draws apps and packages from npm, Yarn and pnpm declarations", async () => {
    assert.deepEqual(resolveWorkspaceGlobs({ workspaces: ["x/*"] }, "packages:\n  - y/*\n"), ["y/*"]);
    const manifests = {
      "apps/web/package.json": JSON.stringify({ name: "web", dependencies: { "@acme/ui": "*", next: "1" } }),
      "packages/ui/package.json": JSON.stringify({ name: "@acme/ui" }),
    };
    const variants: Array<Record<string, string>> = [
      { "package.json": JSON.stringify({ workspaces: ["apps/*", "packages/*"] }) },
      { "package.json": JSON.stringify({ workspaces: { packages: ["apps/*", "packages/*"] } }) },
      { "package.json": "{}", "pnpm-workspace.yaml": "packages:\n  - apps/*\n  - packages/*\n" },
    ];
    for (const root of variants) {
      const gh = fakeGitHub({ ...root, ...manifests });
      const { source } = await analyzeGitHubRepo("acme/mono", { fetchImpl: gh.fetchImpl });
      assert.match(source, /group apps "Applications" color=cyan/);
      assert.match(source, /group packages "Packages" color=violet/);
      assert.match(source, /web -> ui "uses" flow=packet/);
      clean(source);
    }
  });

  it("uses the folder convention only for two or more packages", async () => {
    const two = fakeGitHub({
      "packages/a/package.json": '{"name":"a"}',
      "packages/b/package.json": '{"name":"b"}',
    });
    assert.match((await analyzeGitHubRepo("acme/mono", { fetchImpl: two.fetchImpl })).source, /Monorepo Architecture/);

    const one = fakeGitHub({ "packages/a/package.json": '{"name":"a"}' });
    assert.match((await analyzeGitHubRepo("acme/mono", { fetchImpl: one.fetchImpl })).source, /System Architecture/);
    assert.equal(one.calls.some((url) => url.includes("packages/a")), false);
  });

  it("leaves single-package output unchanged and honors workspaces: false", () => {
    const base = { name: "solo", files: ["src/index.ts"], packageJson: { name: "solo", dependencies: { express: "5" } } };
    const expected = generateWirepulseFromSnapshot(base);
    const workspacePackages = [pkg("packages/a", "a"), pkg("packages/b", "b")];
    assert.equal(generateWirepulseFromSnapshot({ ...base, workspacePackages: [workspacePackages[0]] }), expected);
    assert.equal(generateWirepulseFromSnapshot({ ...base, workspacePackages }, { workspaces: false }), expected);
    assert.notEqual(generateWirepulseFromSnapshot({ ...base, workspacePackages }), expected);
  });

  it("caps reads, concurrency and visible nodes", async () => {
    const dirs = Array.from({ length: 30 }, (_, i) => `packages/p${String(i).padStart(2, "0")}`);
    let reads = 0;
    let active = 0;
    let peak = 0;
    const { packages, omitted } = await collectWorkspacePackages(
      dirs,
      async (file) => {
        reads++;
        peak = Math.max(peak, ++active);
        await new Promise((resolve) => setTimeout(resolve, 1));
        active--;
        return JSON.stringify({ name: file.split("/")[1] });
      },
      { limit: 12, concurrency: 4 }
    );
    assert.equal(reads, 12);
    assert.ok(peak <= 4);
    assert.equal(omitted, 18);

    const wp = generateWirepulseFromSnapshot({ name: "big", files: [], workspacePackages: packages, omittedWorkspaces: omitted });
    assert.equal(nodeLines(wp).filter((l) => !l.startsWith("node more ")).length, 10);
    assert.match(wp, /node more "\+20 packages"/);
    assert.match(wp, /subtitle: 30 packages/);
    clean(wp);
  });

  it("keeps two API calls, tolerates truncated trees and preserves the 403 message", async () => {
    const manifests: Record<string, string> = { "package.json": "{}" };
    for (let i = 0; i < 20; i++) manifests[`packages/p${i}/package.json`] = JSON.stringify({ name: `p${i}` });
    const gh = fakeGitHub(manifests, { truncated: true });
    const { source } = await analyzeGitHubRepo("acme/mono", { fetchImpl: gh.fetchImpl });
    assert.equal(gh.calls.filter((url) => url.startsWith("https://api.github.com/")).length, 2);
    assert.equal(gh.calls.filter((url) => /packages\/p\d+\/package\.json$/.test(url)).length, 12);
    assert.ok(gh.peak() <= 4);
    assert.ok(source.startsWith("# Note: GitHub truncated"));
    clean(source);

    const limited = fakeGitHub({}, { status: 403 });
    await assert.rejects(analyzeGitHubRepo("acme/mono", { fetchImpl: limited.fetchImpl }), /rate limit reached \(60 req\/hr\)/);
  });

  it("keeps a monorepo stack card within six grouped nodes", () => {
    const workspacePackages = Array.from({ length: 9 }, (_, i) =>
      pkg(`packages/p${i}`, `p${i}`, i ? { dependencies: { p0: "*" } } : {})
    );
    const wp = generateWirepulseFromSnapshot({ name: "m", files: [], workspacePackages }, { preset: "stack-card" });
    assert.equal(nodeLines(wp).length, 6);
    assert.ok(nodeLines(wp).every((l) => l.includes("group=stack")));
    assert.match(wp, /node more "\+4 packages"/);
    assert.match(wp, /p1 -> p0 flow=dash/);
    assert.match(wp, /speed: slow/);
    clean(wp);
  });

  it("sanitizes scoped and reserved package names", () => {
    const names = ["@acme/ui-kit", "node", "more", "edge", "@other/ui-kit", "9lives"];
    const workspacePackages = names.map((name, i) =>
      pkg(`apps/a${i}`, name, { dependencies: Object.fromEntries(names.map((n) => [n, "*"])) })
    );
    const wp = generateWirepulseFromSnapshot({ name: "m", files: [".github/workflows/ci.yml", "Dockerfile"], workspacePackages });
    for (const id of ["ui_kit", "ui_kit_2", "pkg_node", "pkg_more", "pkg_edge", "pkg_9lives"]) {
      assert.match(wp, new RegExp(`^node ${id} `, "m"));
    }
    assert.match(wp, /pkg_node -> ci "verify" flow=dash/);
    assert.equal(wp.split("\n").filter((l) => / "(uses|dev)" /.test(l)).length, 16);
    clean(wp);
  });

  it("is deterministic for shuffled file lists", async () => {
    const files = ["apps/web/package.json", "packages/b/package.json", "packages/a/package.json", "Dockerfile"];
    const build = async (list: string[]) => {
      const dirs = discoverWorkspaceDirs(list, ["apps/*", "packages/*"]);
      const { packages } = await collectWorkspacePackages(dirs, async (f) => JSON.stringify({ name: f.split("/")[1] }), {
        limit: 12,
        concurrency: 4,
      });
      return generateWirepulseFromSnapshot({ name: "m", files: list, workspacePackages: packages });
    };
    assert.equal(await build([...files].reverse()), await build(files));
  });

  it("finds local workspace packages beyond the 400-file walk cap", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wirepulse-mono-"));
    try {
      fs.mkdirSync(path.join(dir, "a-filler"));
      for (let i = 0; i < 450; i++) fs.writeFileSync(path.join(dir, "a-filler", `f${i}.txt`), "");
      for (const name of ["core", "build", "ui"]) {
        fs.mkdirSync(path.join(dir, "packages", name), { recursive: true });
        fs.writeFileSync(path.join(dir, "packages", name, "package.json"), JSON.stringify({ name }));
      }
      const snapshot = await buildLocalSnapshot(dir);
      assert.deepEqual(snapshot.workspacePackages?.map((p) => p.name), ["build", "core", "ui"]);
      clean(generateWirepulseFromSnapshot(snapshot));
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("keeps depends_on conditions as edge labels", () => {
    const compose = [
      "services:",
      "  api:",
      "    image: node",
      "    depends_on:",
      "      db:",
      "        condition: service_healthy",
      "        restart: false",
      "      migrate:",
      '        condition: "service_completed_successfully"',
      "      cache: { condition: service_healthy, required: true }",
      "      events: { condition: service_started }",
      "      auth:",
      "        condition: service_started",
      "  worker:",
      "    image: node",
      "    depends_on: [db, cache]",
      "  db:",
      "    image: postgres",
      "  migrate:",
      "    image: flyway",
      "  cache:",
      "    image: redis",
      "  events:",
      "    image: rabbitmq",
      "  auth:",
      "    image: keycloak",
    ].join("\n");
    const { source, warnings } = convertComposeWithWarnings(compose);
    assert.deepEqual(warnings, []);
    const labels = [...source.matchAll(/^(\w+ -> \w+) "([^"]*)"/gm)].map((m) => `${m[1]}: ${m[2]}`);
    assert.deepEqual(labels, [
      "api -> db: healthy",
      "api -> migrate: completed successfully",
      "api -> cache: healthy",
      "api -> events: events",
      "api -> auth: depends_on",
      "worker -> db: depends_on",
      "worker -> cache: cache",
    ]);
    assert.match(compileDiagram(source).svg, /completed successfully/);
  });

  it("CLI import --strict accepts mapped conditions and refuses unknown ones", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wirepulse-condition-"));
    const run = (condition: string) => {
      const file = path.join(dir, "compose.yaml");
      fs.writeFileSync(
        file,
        `services:\n  api:\n    image: node\n    depends_on:\n      db: { condition: ${condition} }\n  db:\n    image: postgres\n`
      );
      return spawnSync(process.execPath, [path.resolve("dist/cli.js"), "import", file, "-o", path.join(dir, "out.wp"), "--strict"], { encoding: "utf8" });
    };
    try {
      assert.equal(run("service_healthy").status, 0);
      const refused = run("service_ready");
      assert.equal(refused.status, 1);
      assert.match(refused.stderr, /5.*`condition`/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("warns on inline depends_on options that the diagram cannot show", () => {
    const yaml = `
services:
  api:
    image: node:22
    depends_on:
      db: { condition: service_healthy, restart: true }
  db:
    image: postgres:16
`;
    const { warnings } = convertComposeWithWarnings(yaml);
    assert.ok(warnings.some((w) => w.line === 6 && /`depends_on` option `restart`/.test(w.message)));
  });

  it("detects root package.json and workspaces past the 600-entry tree slice", async () => {
    const manifests: Record<string, string> = {};
    for (let i = 0; i < 610; i++) {
      manifests[`assets/f${String(i).padStart(4, "0")}.txt`] = "";
    }
    manifests["package.json"] = JSON.stringify({ name: "huge-mono", workspaces: ["apps/*", "packages/*"] });
    manifests["apps/web/package.json"] = JSON.stringify({ name: "@acme/web", dependencies: { "@acme/ui": "workspace:*" } });
    manifests["packages/ui/package.json"] = JSON.stringify({ name: "@acme/ui" });
    const gh = fakeGitHub(manifests);
    const { source } = await analyzeGitHubRepo("acme/huge-mono", { fetchImpl: gh.fetchImpl });
    assert.match(source, /group apps "Applications"/);
    assert.match(source, /group packages "Packages"/);
    assert.match(source, /web -> ui "uses"/);
    clean(source);
  });

  it("skips local workspace collection when workspaces: false", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wirepulse-nows-"));
    try {
      for (const name of ["web", "ui"]) {
        fs.mkdirSync(path.join(dir, "packages", name), { recursive: true });
        fs.writeFileSync(path.join(dir, "packages", name, "package.json"), JSON.stringify({ name }));
      }
      const snapshot = await buildLocalSnapshot(dir, { workspaces: false });
      assert.equal(snapshot.workspacePackages, undefined);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("truncates very long strings within maxPx in a single pass", () => {
    const huge = "a".repeat(2000);
    const cut = truncateToWidth(huge, 120, SUB_PX);
    assert.ok(cut.endsWith("…"));
    assert.ok(estimateTextWidth(cut, SUB_PX) <= 120);
    assert.ok(estimateTextWidth(cut.slice(0, -1) + "a…", SUB_PX) > 120);
  });

  it("classifies peer/dev-only UI packages under packages/* as UI Library", () => {
    const workspacePackages = [
      pkg("apps/web", "@acme/web", { dependencies: { next: "^15.0.0", react: "^19.0.0", "@acme/ui": "workspace:*" } }),
      pkg("packages/ui", "@acme/ui", {
        peerDependencies: { react: "^19.0.0" },
        devDependencies: { react: "^19.0.0", vite: "^6.0.0" },
      }),
    ];
    const wp = generateWirepulseFromSnapshot({ name: "ui-mono", files: [], workspacePackages });
    assert.match(wp, /node ui "@acme\/ui" sub="UI Library" icon=layers/);
    assert.doesNotMatch(wp, /node ui .*React SPA/);
    clean(wp);
  });
});
