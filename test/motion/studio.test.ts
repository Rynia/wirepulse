import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildStudioHtml, startStudioServer } from "../../src/index.js";
import type { MotionInfo } from "../../src/index.js";

const opts = { initialSource: "a -> b", canSaveToDisk: false, version: "test" };

describe("Studio MOTION panel", () => {
  for (const mode of ["server", "static"] as const) {
    it(`offers every setting once on the ${mode} page`, () => {
      const html = buildStudioHtml({ ...opts, mode, apiToken: "t" });
      assert.equal(html.match(/<details id="motion-panel"/g)?.length, 1);
      const offered = [...html.matchAll(/data-motion-key="(\w+)" data-motion-value="(\w+)" aria-pressed="false"/g)];
      assert.deepEqual(offered.map(([, key, value]) => `${key}: ${value}`), [
        "flow: packet", "flow: pulse", "flow: comet", "flow: dash", "flow: solid",
        "motion: parallel", "motion: cascade",
        "speed: slow", "speed: normal", "speed: fast",
      ]);
      assert.match(html, /<span id="motion-status" role="status">/);
      assert.match(html, /async function apiSetMotion\(payload\)/);
    });

    it(`formats the footer on the ${mode} page`, () => {
      const html = buildStudioHtml({ ...opts, mode, apiToken: "t" });
      const source = /function motionSummary\([\s\S]*?\n    \}/.exec(html)?.[0];
      assert.ok(source, "motionSummary");
      const summary = new Function(`return ${source};`)() as (motion: Partial<MotionInfo>) => string;
      const base = { enabled: true, stages: 4, loopMs: 2000, overrides: 0 };
      assert.equal(summary(base), "4 stages · 2.0s loop · Zero JS");
      assert.equal(summary({ ...base, stages: 1, overrides: 2 }), "1 stage · 2.0s loop · Zero JS · 2 edges set own flow");
      assert.equal(summary({ ...base, stages: 0 }), "Static · Zero JS");
      assert.match(summary({ ...base, enabled: false }), /^Classic/);
    });
  }

  it("keeps the reduced-motion preview out of exports", () => {
    const html = buildStudioHtml({ ...opts, mode: "static" });
    // The class goes on the container; exports serialize the <svg> inside it.
    assert.match(html, /svgContainer\.classList\.toggle\('preview-reduced'/);
    assert.match(html, /\.preview-reduced \.wp-m \{ display: none; \}/);
  });

  it("syncs both ways through the local server", async () => {
    const studio = await startStudioServer({ port: 0, version: "test" });
    try {
      const html = await (await fetch(studio.url)).text();
      const token = /"apiToken":"([0-9a-f]+)"/.exec(html)![1];
      const post = (path: string, body: unknown, headers = { "X-Wirepulse-Token": token }) =>
        fetch(studio.url + path, {
          method: "POST",
          headers: { "Content-Type": "application/json", ...headers },
          body: JSON.stringify(body),
        });

      // Panel to source.
      let source = "a -> b\nb -> c";
      for (const [key, value] of [["motion", "cascade"], ["flow", "comet"], ["speed", "fast"]]) {
        source = ((await (await post("/api/set-motion", { source, key, value })).json()) as { source: string }).source;
      }
      assert.match(source, /motion: cascade\nflow: comet\nspeed: fast\n/);

      // Source to panel.
      const { motion } = (await (await post("/api/render", { source, speedMultiplier: 2 })).json()) as { motion: MotionInfo };
      assert.deepEqual(
        [motion.enabled, motion.mode, motion.flow, motion.speed, motion.stages, motion.loopMs],
        [true, "cascade", "comet", "fast", 2, 1080]
      );

      for (const body of [{ source, key: "title", value: "x" }, { source, key: "flow", value: "x\nnode y" }]) {
        assert.equal((await post("/api/set-motion", body)).status, 400);
      }
      assert.equal((await post("/api/set-motion", {}, { "X-Wirepulse-Token": "" })).status, 403);
    } finally {
      await studio.close();
    }
  });
});
