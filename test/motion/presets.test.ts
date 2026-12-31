import { spawnSync } from "node:child_process";
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { MOTION_PRESETS, getMotionPreset, resolvePresetLayers } from "../../src/motion/index.js";
import type { MotionLayer, MotionPreset } from "../../src/motion/index.js";

function presetReturning(layers: unknown): MotionPreset {
  return { id: "bad", label: "Bad", layers: () => layers as MotionLayer[] };
}

describe("motion presets", () => {
  it("registers exactly the built-in flows, in a stable order", () => {
    assert.deepEqual(Object.keys(MOTION_PRESETS), ["comet", "dash", "packet", "pulse", "solid"]);
    assert.equal(getMotionPreset("comet"), MOTION_PRESETS.comet);
    assert.equal(getMotionPreset("nope"), undefined);
    assert.equal(getMotionPreset("constructor"), undefined);
  });

  it("keeps the generated registry in sync with the presets folder", () => {
    const run = spawnSync(process.execPath, ["scripts/generate-motion-registry.mjs", "--check"], {
      encoding: "utf8",
    });
    assert.equal(run.status, 0, run.stderr);
  });

  for (const [id, preset] of Object.entries(MOTION_PRESETS)) {
    it(`${id} returns valid, numeric-only, deterministic layers`, () => {
      assert.equal(preset.id, id);
      assert.ok(preset.label.length > 0);
      for (const strokeWidth of [0.5, 1.6, 2, 8]) {
        const context = { strokeWidth };
        const layers = resolvePresetLayers(preset, context);
        assert.ok(layers.length > 0);
        for (const value of layers.flatMap((layer) => Object.values(layer))) {
          assert.equal(typeof value, "number");
          assert.ok(Number.isFinite(value) && value >= 0 && !Object.is(value, -0));
        }
        assert.deepEqual(layers, preset.layers(context));
        assert.deepEqual(resolvePresetLayers(preset, context), layers);
      }
    });
  }

  it("comet is the exact 3-layer zero-blur spec", () => {
    const layers = resolvePresetLayers(MOTION_PRESETS.comet, { strokeWidth: 2 });
    assert.deepEqual(
      layers.map(({ length, width, opacity }) => ({ length, width, opacity })),
      [
        { length: 3, width: 2.5, opacity: 1 },
        { length: 9, width: 2, opacity: 0.45 },
        { length: 18, width: 2, opacity: 0.15 },
      ]
    );
  });

  it("comet heads stay aligned, with the trail behind", () => {
    const head = 50;
    for (const { length, offset } of resolvePresetLayers(MOTION_PRESETS.comet, { strokeWidth: 2 })) {
      // A dash with stroke-dashoffset `o` covers [-o, -o + length] along the path.
      const start = head - offset;
      assert.equal(start + length, head);
    }
  });

  it("dash repeats seamlessly over the normalised path", () => {
    const [layer] = resolvePresetLayers(MOTION_PRESETS.dash, { strokeWidth: 2 });
    assert.equal(100 % (layer.length + (layer.gap ?? NaN)), 0);
  });

  it("rejects anything but in-range numbers", () => {
    const good = { length: 3, width: 2, opacity: 1, offset: 3 };
    const context = { strokeWidth: 2 };
    assert.deepEqual(resolvePresetLayers(presetReturning([good]), context), [good]);

    const bad: unknown[] = [
      undefined,
      "<path/>",
      [],
      [null],
      ["stroke:red"],
      [{ ...good, length: "3" }],
      [{ ...good, length: 0 }],
      [{ ...good, length: 101 }],
      [{ ...good, width: NaN }],
      [{ ...good, width: Infinity }],
      [{ ...good, opacity: 1.1 }],
      [{ ...good, offset: "0;}</style><script>" }],
      [{ ...good, offset: undefined }],
      [{ ...good, offset: -1 }],
      [{ ...good, gap: -1 }],
      [{ ...good, gap: null }],
      [{ ...good, css: "filter:blur(2px)" }],
    ];
    for (const layers of bad) {
      assert.throws(() => resolvePresetLayers(presetReturning(layers), context), /Motion preset "bad"/);
    }

    for (const strokeWidth of [0, -1, NaN, "2" as unknown as number]) {
      assert.throws(() => resolvePresetLayers(MOTION_PRESETS.comet, { strokeWidth }));
    }
  });
});
