import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { convertMermaidWithWarnings } from "../src/index.js";

function convert(...statements: string[]): { nodes: string[]; edges: string[]; source: string } {
  const { source, warnings } = convertMermaidWithWarnings(["flowchart LR", ...statements].join("\n"));
  assert.deepEqual(warnings, []);
  const lines = source.split("\n");
  return {
    nodes: lines.filter((l) => l.startsWith("node ")).map((l) => l.split(" ")[1]),
    edges: lines.filter((l) => /^\S+ <?-> /.test(l)).map((l) => l.replace(/ color=\w+$/, "")),
    source,
  };
}

describe("Mermaid chained edges", () => {
  it("expands a chain into one edge per link with no phantom nodes", () => {
    const { nodes, edges } = convert("A --> B --> C");
    assert.deepEqual(nodes, ["A", "B", "C"]);
    assert.deepEqual(edges, ["A -> B flow=packet", "B -> C flow=packet"]);
  });

  it("combines node groups with chains", () => {
    const { nodes, edges } = convert("A & B --> C --> D & E");
    assert.deepEqual([...nodes].sort(), ["A", "B", "C", "D", "E"]);
    assert.deepEqual(edges, [
      "A -> C flow=packet",
      "B -> C flow=packet",
      "C -> D flow=packet",
      "C -> E flow=packet",
    ]);
  });

  it("connects every source to every target", () => {
    assert.deepEqual(convert("A & B --> C & D").edges, [
      "A -> C flow=packet",
      "A -> D flow=packet",
      "B -> C flow=packet",
      "B -> D flow=packet",
    ]);
  });

  it("keeps the label, style and direction of each link", () => {
    const { edges } = convert(
      "A -->|one| B -. two .-> C ==>|\"three (3)\"| D <--> E --- F == four ==> G -- five --> H"
    );
    assert.deepEqual(edges, [
      'A -> B "one" flow=packet',
      'B -> C "two" flow=dash',
      'C -> D "three (3)" flow=pulse',
      "D <-> E flow=packet",
      "E -> F flow=solid",
      'F -> G "four" flow=pulse',
      'G -> H "five" flow=packet',
    ]);
  });

  it("ends a one-character inline label at its own arrow", () => {
    const { nodes, edges } = convert("A -- x --> B --> C", "C == y ==> D ==> E", "E -. z .-> F -.-> G -. w .-> H");
    assert.deepEqual([...nodes].sort(), ["A", "B", "C", "D", "E", "F", "G", "H"]);
    assert.deepEqual(edges, [
      'A -> B "x" flow=packet',
      "B -> C flow=packet",
      'C -> D "y" flow=pulse',
      "D -> E flow=pulse",
      'E -> F "z" flow=dash',
      "F -> G flow=dash",
      'G -> H "w" flow=dash',
    ]);
  });

  it("ignores arrows and ampersands inside labels", () => {
    const { nodes, edges, source } = convert(
      'A["x --> y & z"] -->|p --- q & r| B[R & D] & C("a ) --> b") --> D{"m ==> n"}'
    );
    assert.deepEqual([...nodes].sort(), ["A", "B", "C", "D"]);
    assert.deepEqual(edges, [
      'A -> B "p --- q & r" flow=packet',
      'A -> C "p --- q & r" flow=packet',
      "B -> D flow=packet",
      "C -> D flow=packet",
    ]);
    for (const label of ["x --> y & z", "R & D", "a ) --> b", "m ==> n"]) {
      assert.ok(source.includes(`"${label}"`), label);
    }
  });

  it("puts chained nodes in the enclosing subgraph", () => {
    const { source } = convert("subgraph core [Core]", "A --> B --> C", "end");
    assert.equal(source.match(/ group=core/g)?.length, 3);
  });

  it("still warns about a link it cannot read", () => {
    for (const statement of ["A --> B -->> C", "A --> B --o C", "A --> B -->"]) {
      const { warnings } = convertMermaidWithWarnings(`flowchart LR\n${statement}`);
      assert.deepEqual(warnings.map((w) => w.line), [2], statement);
    }
  });
});
