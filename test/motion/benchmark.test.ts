import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseDiagram, renderSvg } from "../../src/index.js";

/** A layered service graph: `edges` edges over columns of four nodes. */
function graph(edges: number, header: string): string {
  const lines = Array.from({ length: edges }, (_, i) => {
    const column = Math.floor(i / 8);
    return `n${column}_${i % 4} -> n${column + 1}_${(i + (i % 8 < 4 ? 0 : 1)) % 4}`;
  });
  return `${header}\n${lines.join("\n")}`;
}

function measure(source: string): { ms: number; bytes: number; svg: string } {
  const { spec } = parseDiagram(source);
  let svg = "";
  const times = Array.from({ length: 7 }, () => {
    const start = performance.now();
    svg = renderSvg(spec);
    return performance.now() - start;
  });
  return { ms: times.sort((a, b) => a - b)[3], bytes: Buffer.byteLength(svg), svg };
}

describe("motion benchmark", () => {
  for (const edges of [20, 50, 100, 200]) {
    it(`renders ${edges} edges`, (t) => {
      const classic = measure(graph(edges, ""));
      const motion = measure(graph(edges, "motion: cascade\nflow: comet"));
      const kb = (bytes: number): string => `${(bytes / 1024).toFixed(1)} KB`;
      t.diagnostic(
        `${edges} edges: comet cascade ${motion.ms.toFixed(1)} ms, ${kb(motion.bytes)}; classic ${classic.ms.toFixed(1)} ms, ${kb(classic.bytes)}`
      );
      // Loose enough for a busy CI machine; catches anything quadratic going wrong.
      assert.ok(motion.ms < 1000, `${motion.ms} ms`);
      assert.ok(motion.bytes < 250_000, "within the validator's README size limit");
      assert.equal(/@keyframes/.test(motion.svg), edges <= 128);
    });
  }
});
