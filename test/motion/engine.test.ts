import { createHash } from "node:crypto";
import fs from "node:fs";
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { layoutDiagram } from "../../src/layout.js";
import { compileDiagram, describeMotion, parseDiagram, TEMPLATES, updateMotionInSource } from "../../src/index.js";
import { MOTION_LIMITS, MOTION_PRESETS, planMotion } from "../../src/motion/index.js";
import type { MotionPlan } from "../../src/motion/index.js";

const FLOWS = Object.keys(MOTION_PRESETS);
const ANIMATED_FLOWS = FLOWS.filter((flow) => flow !== "solid");
const MODES = ["parallel", "cascade"] as const;

/** Fan-out, join, cycle, self-loop, `<->`, packet trains and mixed speeds in one diagram. */
const MIXED = `title: Mixed
node a "A" pulse=true
a -> b
a -> c speed=slow
b -> d speed=fast
c -> d packets=3
d -> e
e -> d
e -> e
d <-> f "both"
f -> g`;

function svgOf(source: string, options = {}): string {
  const result = compileDiagram(source, options);
  assert.deepEqual(result.errors, []);
  assert.equal(result.validation.githubSafe, true, JSON.stringify(result.validation.issues));
  return result.svg;
}

function planOf(source: string): MotionPlan {
  const { spec, errors } = parseDiagram(source);
  assert.deepEqual(errors, []);
  return planMotion(spec);
}

const chain = (count: number, attrs = "", arrow = "->"): string =>
  Array.from({ length: count }, (_, i) => `n${i} ${arrow} n${i + 1} ${attrs}`).join("\n");
/** Independent edges, so a single cascade stage whatever the count. */
const pairs = (count: number, attrs = ""): string =>
  Array.from({ length: count }, (_, i) => `a${i} -> b${i} ${attrs}`).join("\n");

/** Asserts the Safari / Camo rules on a finished SVG. */
function assertSafariSafe(svg: string): void {
  assert.equal(svg.match(/<style\b/g)?.length, 1, "one <style> block");
  assert.doesNotMatch(svg, /<animate|<set\b|\sstyle="|will-change|feGaussianBlur|wp-glow/);

  const css = /<style>([\s\S]*?)<\/style>/.exec(svg)![1];
  const offsets = [...css.matchAll(/stroke-dashoffset:([^;}]*)/g)].map((match) => match[1]);
  assert.ok(offsets.length > 0);
  for (const value of offsets) assert.match(value, /^\d+(\.\d+)?$/, `unitless and not negative: ${value}`);

  const arrays = [...css.matchAll(/stroke-dasharray:([^;}]*)/g)].map((match) => match[1].trim());
  assert.ok(arrays.length > 0);
  for (const value of arrays) {
    assert.match(value, /^\d+(\.\d+)?( \d+(\.\d+)?)+$/, `unitless: ${value}`);
    assert.equal(value.split(" ").length % 2, 0, `even count: ${value}`);
  }

  // Offsets count down within every animation.
  for (const [, body] of css.matchAll(/@keyframes wp-m-k\d+\{((?:[^{}]*\{[^{}]*\})*)\}/g)) {
    const values = [...body.matchAll(/stroke-dashoffset:([\d.]+)/g)].map((match) => Number(match[1]));
    assert.equal(values.length, 2);
    assert.ok(values[0] > values[1] && values[1] > 0, body);
  }

  for (const [path] of svg.matchAll(/<path[^>]*class="wp-m [^>]*>/g)) {
    assert.match(path, /pathLength="100"/);
    assert.doesNotMatch(path, /filter|dash/);
  }
}

describe("motion engine: Safari and Camo rules", () => {
  for (const flow of ANIMATED_FLOWS) {
    for (const mode of MODES) {
      it(`${flow} + ${mode} is unitless, positive, even-paired and in one style block`, () => {
        for (const speed of ["slow", "normal", "fast"]) {
          assertSafariSafe(svgOf(`motion: ${mode}\nflow: ${flow}\nspeed: ${speed}\n${MIXED}`));
        }
      });
    }
  }

  it("is CSP-safe for every flow, mode and layout mode, light and dark", () => {
    for (const flow of FLOWS) {
      for (const mode of MODES) {
        for (const theme of ["auto", "paper", "midnight"]) {
          svgOf(`motion: ${mode}\nflow: ${flow}\n${MIXED}`, { theme });
          svgOf(`mode: sequence\nmotion: ${mode}\nflow: ${flow}\n${MIXED}`, { theme });
        }
      }
    }
  });

  it("shares keyframes per stage, not per edge", () => {
    const keyframes = (source: string): number =>
      planOf(`motion: cascade\nflow: comet\n${source}`).css.match(/@keyframes/g)!.length;
    // Three comet layers in a single stage, for 1 edge as for 60.
    assert.equal(keyframes(pairs(1)), 3);
    assert.equal(keyframes(pairs(60)), 3);
    assert.equal(keyframes(chain(4)), 12);
  });

  it("never shows two dashes of a sweep at once, and none at rest", () => {
    for (const flow of ["packet", "pulse", "comet"]) {
      for (const packets of [1, 3]) {
        const plan = planOf(`motion: cascade\na -> b flow=${flow} packets=${packets}`);
        for (const { className } of plan.overlays.get(0)!) {
          const [, layer, frames] = className.split(" ");
          const dashes = new RegExp(`\\.${layer}\\{[^}]*dasharray:([\\d. ]+)`).exec(plan.css)![1].split(" ").map(Number);
          const [from, to] = [...new RegExp(`@keyframes ${frames}\\{(.*)\\}`).exec(plan.css)![1]
            .matchAll(/dashoffset:([\d.]+)/g)].map((match) => Number(match[1]));
          const period = dashes.reduce((sum, value) => sum + value, 0);
          const pattern = period - dashes[dashes.length - 1];
          /** Copies of the dash pattern that touch the path at a given offset. */
          const visible = (offset: number): number =>
            [-2, -1, 0, 1, 2, 3].filter((k) => k * period - offset <= 100 && k * period - offset + pattern >= 0).length;
          assert.equal(visible(from), 0);
          assert.equal(visible(to), 0);
          for (let offset = to; offset <= from; offset++) assert.ok(visible(offset) <= 1);
        }
      }
    }
  });
});

describe("motion engine: frame 0 and reduced motion", () => {
  const svg = svgOf(`motion: cascade\nflow: comet\n${MIXED}`);

  it("draws a complete static base under every overlay", () => {
    const groups = [...svg.matchAll(/<g class="wp-edge"[\s\S]*?\n  <\/g>/g)].map((match) => match[0]);
    assert.equal(groups.length, 9);
    for (const group of groups) {
      assert.match(group, /<path id="wp-path-\d+" d="[^"]+" class="wp-edge-base" marker-end=/);
      assert.ok(group.indexOf("wp-edge-base") < group.indexOf('class="wp-m '));
    }
  });

  it("hides overlays by default and animates only under no-preference", () => {
    const css = /<style>([\s\S]*?)<\/style>/.exec(svg)![1];
    assert.match(css, /\.wp-m\{display:none;/);
    const outside = css
      .replace(/@media \(prefers-reduced-motion: no-preference\)\{\n[\s\S]*?\n\}/g, "")
      .replace(/@keyframes[^\n]*/g, "");
    assert.doesNotMatch(outside, /animation/);
    assert.doesNotMatch(outside, /display:inline/);
  });

  it("pauses at a frame where nothing is missing", () => {
    assert.match(svgOf(`motion: cascade\n${MIXED}`, { paused: true }), /animation-play-state:paused/);
  });
});

describe("motion engine: cascade", () => {
  it("runs fan-out together, waits at joins and returns <-> in a later stage", () => {
    const plan = planOf(`motion: cascade\nflow: pulse\na -> b\nb -> c\nb -> d\nc -> e\nd -> e\ne <-> f`);
    assert.equal(plan.stages, 5);
    const frames = (index: number, direction = 1): string[] =>
      plan.overlays.get(index)!.filter((o) => o.direction === direction).map((o) => o.className.split(" ")[2]);
    assert.deepEqual(frames(1), frames(2));
    assert.deepEqual(frames(3), frames(4));
    assert.notDeepEqual(frames(1), frames(3));
    assert.equal(frames(5, -1).length, 1);
    assert.notDeepEqual(frames(5), frames(5, -1));
  });

  it("draws return trips along the reversed path", () => {
    const [forward, back] = [...svgOf(`motion: cascade\nflow: pulse\na <-> b`).matchAll(/<path d="([^"]+)" pathLength/g)];
    const numbers = (path: string): string[] => path.match(/-?[\d.]+/g)!;
    assert.deepEqual(numbers(back[1]).slice(0, 2), numbers(forward[1]).slice(-2));
  });

  it("puts a cycle in one stage", () => {
    assert.equal(planOf(`motion: cascade\na -> b\nb -> c\nc -> a`).stages, 1);
    assert.equal(planOf(`motion: cascade\nx -> a\na -> b\nb -> a\nb -> y`).stages, 3);
  });

  it("spends no time on solid edges but lets them order the flow", () => {
    const plan = planOf(`motion: cascade\na -> b\nb -> c flow=solid\nc -> d`);
    assert.equal(plan.stages, 2);
    assert.equal(plan.animatedEdges, 2);
    assert.equal(plan.overlays.has(1), false);
  });

  it("follows message order in sequence diagrams", () => {
    assert.equal(planOf(`mode: sequence\nmotion: cascade\na -> b\nb -> c\nc -> b\nb -> a`).stages, 4);
  });

  it("scales the loop with the speed multiplier", () => {
    const { spec } = parseDiagram(`motion: cascade\na -> b`);
    assert.equal(describeMotion(spec).loopMs, 2400);
    assert.equal(describeMotion(spec, 2).loopMs, 1200);
    assert.match(planMotion(spec, 2).css, /animation:1\.2s linear infinite/);
  });
});

describe("motion engine: guardrails", () => {
  const codes = (plan: MotionPlan): string[] => plan.warnings.map((warning) => warning.code);

  it("draws comets with one layer above 64 comet edges", () => {
    const at = planOf(`motion: cascade\nflow: comet\n${pairs(64)}`);
    assert.deepEqual(codes(at), []);
    assert.equal(at.overlays.get(0)!.length, 3);

    const above = planOf(`motion: cascade\nflow: comet\n${pairs(65)}`);
    assert.deepEqual(codes(above), ["comet-simplified"]);
    assert.equal(above.animatedEdges, 65);
    for (const overlays of above.overlays.values()) assert.equal(overlays.length, 1);
    assertSafariSafe(svgOf(`motion: cascade\nflow: comet\n${pairs(65)}`));

    // Only comets count.
    assert.deepEqual(codes(planOf(`motion: cascade\n${pairs(60, "flow=comet")}\n${chain(20, "flow=dash")}`)), []);
  });

  it("falls back to a static SVG above 128 animated edges", () => {
    const at = planOf(`motion: parallel\n${pairs(128)}\n${chain(40, "flow=solid")}`);
    assert.deepEqual(codes(at), []);
    assert.equal(at.animatedEdges, 128);

    const source = `motion: parallel\n${pairs(129)}`;
    const above = planOf(source);
    assert.deepEqual(codes(above), ["too-many-edges"]);
    assert.deepEqual([above.fallback, above.css, above.overlays.size, above.stages], [true, "", 0, 0]);
    const result = compileDiagram(source);
    assert.match(result.warnings[0], /129 animated edges.*static SVG/);
    assert.doesNotMatch(result.svg, /animation|@keyframes/);
    assert.equal(result.svg.match(/class="wp-edge-base"/g)?.length, 129);
  });

  it("merges cascades down to 32 stages, keeping their order", () => {
    assert.deepEqual(codes(planOf(`motion: cascade\n${chain(32)}`)), []);
    for (const count of [33, 70, 128]) {
      const plan = planOf(`motion: cascade\n${chain(count)}`);
      assert.deepEqual(codes(plan), ["stages-merged"]);
      assert.equal(plan.stages, MOTION_LIMITS.stages);
      const order = [...plan.overlays.values()].map(([overlay]) => Number(overlay.className.split("wp-m-k")[1]));
      assert.deepEqual(order, [...order].sort((a, b) => a - b));
    }
  });

  it("falls back to a static SVG above 32 KiB of motion CSS", () => {
    // Every merged stage holds all three speeds, times three comet layers.
    const speeds = ["slow", "normal", "fast"];
    const source =
      `motion: cascade\n` +
      Array.from({ length: 64 }, (_, i) => `n${i} -> n${i + 1} flow=comet speed=${speeds[i % 3]}`).join("\n") +
      "\n" +
      Array.from({ length: 64 }, (_, i) => `n${i} -> n${i + 1} flow=pulse speed=${speeds[(i + 1) % 3]}`).join("\n");
    const plan = planOf(source);
    assert.equal(plan.fallback, true);
    assert.equal(codes(plan).at(-1), "css-too-large");
    assert.doesNotMatch(svgOf(source), /animation|@keyframes/);
  });

  it("stays under the CSS limit in the largest uniform diagram", () => {
    const plan = planOf(`motion: cascade\nflow: comet\n${chain(64, "", "<->")}`);
    assert.equal(plan.fallback, false);
    assert.ok(plan.css.length <= MOTION_LIMITS.cssBytes);
  });
});

describe("motion engine: source syntax", () => {
  it("applies the global flow and speed, with per-edge values winning", () => {
    // The global flow counts even when it follows the edges.
    const { spec, errors } = parseDiagram(`a -> b\nb -> c flow=dash speed=fast\nc -> d flow=nope\nmotion: Cascade\nflow: "comet"`);
    assert.deepEqual(errors, []);
    assert.equal(spec.motion, "cascade");
    assert.deepEqual(spec.edges.map((edge) => edge.flow), ["comet", "dash", "comet"]);
    assert.deepEqual(spec.edges.map((edge) => edge.speed), [undefined, "fast", undefined]);
  });

  it("reads the same settings from JSON", () => {
    const edges = [{ from: "a", to: "b" }, { from: "b", to: "c", flow: "pulse" }];
    const { spec } = parseDiagram(JSON.stringify({ motion: "cascade", flow: "comet", edges }));
    assert.deepEqual([spec.motion, spec.flow], ["cascade", "comet"]);
    assert.deepEqual(spec.edges.map((edge) => edge.flow), ["comet", "pulse"]);
    assert.equal(parseDiagram(JSON.stringify({ motion: "x", flow: 1, edges })).errors.length, 2);
  });

  it("reports unknown values with their line", () => {
    const { spec, errors } = parseDiagram(`motion: wave\nflow: laser\na -> b`);
    assert.deepEqual(errors.map((error) => error.line), [1, 2]);
    assert.deepEqual([spec.motion, spec.flow], [undefined, undefined]);
  });

  it("defaults to parallel packets when only one key is given", () => {
    const info = (source: string) => describeMotion(parseDiagram(source).spec);
    assert.deepEqual([info("flow: dash\na -> b").mode, info("flow: dash\na -> b").enabled], ["parallel", true]);
    assert.equal(info("motion: cascade\na -> b").flow, "packet");
    assert.equal(info("speed: fast\na -> b").enabled, false);
    assert.equal(info("flow: comet\na -> b\nb -> c flow=dash").overrides, 1);
  });

  it("edits directives in place and leaves the rest of the source alone", () => {
    const source = `title: T\r\nspeed: normal\r\n\r\n# note\r\na -> b\r\n`;
    const added = updateMotionInSource(source, "flow", "comet");
    assert.equal(added, `title: T\r\nspeed: normal\r\nflow: comet\r\n\r\n# note\r\na -> b\r\n`);
    assert.equal(updateMotionInSource(added, "flow", "dash"), added.replace("comet", "dash"));
    assert.equal(updateMotionInSource(added, "flow", null), source);
    assert.equal(updateMotionInSource(source, "motion", null), source);
    assert.equal(updateMotionInSource("a -> b", "motion", "cascade"), "motion: cascade\na -> b");
    // The parser uses the last of repeated directives, so that is the one to change.
    assert.equal(updateMotionInSource("flow: dash\nflow: pulse", "flow", "comet"), "flow: dash\nflow: comet");
    assert.deepEqual(JSON.parse(updateMotionInSource(`{"edges":[]}`, "flow", "comet")), { edges: [], flow: "comet" });
    assert.equal(updateMotionInSource("{ broken", "flow", "comet"), "{ broken");
  });
});

describe("motion engine: backward compatibility", () => {
  // Hashes of what v0.7 (origin/main at c3b3222) produced for three themes, playing and
  // paused. A deliberate change to the classic renderer has to update them.
  const hashes = JSON.parse(fs.readFileSync("test/fixtures/legacy-svg-hashes.json", "utf8")) as Record<string, string>;

  for (const [id, expected] of Object.entries(hashes)) {
    it(`${id} is byte-for-byte unchanged`, () => {
      const source = id.startsWith("template:")
        ? TEMPLATES.find((template) => template.id === id.slice("template:".length))!.source
        : fs.readFileSync(id, "utf8").replace(/\r\n/g, "\n");
      const hash = createHash("sha256");
      for (const theme of [undefined, "paper", "midnight"] as const) {
        for (const paused of [false, true]) hash.update(compileDiagram(source, { theme, paused }).svg);
      }
      assert.equal(hash.digest("hex"), expected);
    });
  }

  it("turns the engine on for a standalone per-edge comet, and only for comet", () => {
    const { spec, errors } = parseDiagram("a -> b flow=comet");
    assert.deepEqual(errors, []);
    assert.deepEqual([spec.motion, spec.flow, spec.edges[0].flow], [undefined, undefined, "comet"]);
    const info = describeMotion(spec);
    assert.deepEqual([info.enabled, info.directives, info.mode, info.animatedEdges], [true, false, "parallel", 1]);

    const svg = svgOf("a -> b flow=comet");
    assert.equal(svg.match(/class="wp-m /g)?.length, 3);
    assert.doesNotMatch(svg, /<animateMotion|wp-glow/);
    assertSafariSafe(svg);

    for (const flow of ["packet", "pulse", "dash", "solid"]) {
      assert.equal(describeMotion(parseDiagram(`a -> b flow=${flow}`).spec).enabled, false);
      assert.doesNotMatch(svgOf(`a -> b flow=${flow}`), /class="wp-m /);
    }
  });

  it("still accepts nodes named like the new directives", () => {
    const { spec, errors } = parseDiagram(`flow: -> b\nmotion: <-> flow:`);
    assert.deepEqual(errors, []);
    assert.deepEqual([spec.motion, spec.flow, spec.edges.length], [undefined, undefined, 2]);
  });
});

describe("motion showcase", () => {
  it("opens Studio with comet + cascade: 5 stages in 7.2 s", () => {
    const { spec } = parseDiagram(TEMPLATES[0].source);
    const info = describeMotion(spec);
    assert.deepEqual([info.flow, info.mode, info.stages, info.loopMs], ["comet", "cascade", 5, 7200]);
  });

  it("keeps cards and edge labels clear of each other", () => {
    const { nodes, edges } = layoutDiagram(parseDiagram(TEMPLATES[0].source).spec);
    assert.deepEqual([nodes.length, edges.length], [9, 10]);
    const boxes = [
      ...nodes.map(({ x, y, width, height }) => ({ x, y, width, height })),
      ...edges.map(({ edge, labelX, labelY }) => {
        const width = Math.max(44, Math.ceil(edge.label!.length * 6.4) + 16);
        return { x: labelX - width / 2, y: labelY - 10, width, height: 20 };
      }),
    ];
    const gap = 12;
    boxes.forEach((a, i) => {
      for (const b of boxes.slice(i + 1)) {
        const apart =
          a.x + a.width + gap <= b.x || b.x + b.width + gap <= a.x ||
          a.y + a.height + gap <= b.y || b.y + b.height + gap <= a.y;
        assert.ok(apart, `${JSON.stringify(a)} is too close to ${JSON.stringify(b)}`);
      }
    });
  });

  it("draws comets over edge labels and every other flow behind them", () => {
    for (const flow of ["comet", "packet", "pulse", "dash"]) {
      const svg = svgOf(`motion: cascade\na -> b "call" flow=${flow}`);
      const label = svg.indexOf('class="wp-edge-label-text"');
      assert.ok(label > 0);
      assert.equal(svg.lastIndexOf('class="wp-m ') > label, flow === "comet", flow);
      assert.equal(svg.indexOf('class="wp-m ') > label, flow === "comet", flow);
    }
  });

  it("keeps examples/ai-agent-cascade in sync with the template and the compiler", () => {
    const lf = (file: string): string => fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n");
    assert.equal(lf("examples/ai-agent-cascade.wp"), TEMPLATES[0].source);
    assert.equal(lf("examples/ai-agent-cascade.svg"), compileDiagram(TEMPLATES[0].source).svg);
  });
});
