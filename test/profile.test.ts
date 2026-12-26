import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import {
  buildProfileReadme,
  generateProfileCards,
  parseProfileConfig,
  THEMES,
  validateSvg,
} from "../src/index.js";

const config = {
  name: "Example Developer",
  headline: "Small tools",
  bio: "Synthetic example — no personal data.",
  stats: [{ label: "Projects", value: 4 }, { label: "Tests", value: "100%" }],
  stack: ["TypeScript", "Node.js"],
  projects: [{ name: "Demo toolkit", description: "A local command-line toolkit." }],
};

describe("profile cards", () => {
  it("generates four standalone deterministic, accessible SVG pairs using existing palettes", () => {
    const cards = generateProfileCards(config);
    assert.deepEqual(cards.map(({ id }) => id), ["hero", "stats", "stack", "projects"]);
    assert.deepEqual(cards, generateProfileCards(config));
    for (const card of cards) {
      assert.notEqual(card.light, card.dark);
      for (const [svg, palette] of [[card.light, THEMES.paper.palette], [card.dark, THEMES.midnight.palette]] as const) {
        assert.ok(validateSvg(svg).githubSafe, svg);
        assert.ok(svg.includes(`fill="${palette.cardBg}"`));
        assert.ok(svg.includes(`viewBox="0 0 ${card.width} ${card.height}"`));
        assert.ok(svg.includes(`role="img" aria-labelledby="${card.id}-title ${card.id}-desc"`));
        assert.ok(svg.includes(`<title id="${card.id}-title">`));
        assert.ok(svg.includes(`<desc id="${card.id}-desc">`));
        assert.doesNotMatch(svg, /<script|<image|<foreignObject|\b(?:href|src)=/i);
      }
    }
    assert.match(cards[0].light, /Example Developer/);
    assert.match(cards[1].dark, />4<\/text>/);
    assert.match(cards[2].light, /TypeScript/);
    assert.match(cards[3].light, /Demo toolkit/);
  });

  it("accepts an empty snapshot's optional sections without inventing metrics", () => {
    const cards = generateProfileCards({ name: "Example" });
    assert.match(cards[1].light, /No stats yet/);
    assert.match(cards[2].dark, /No technologies yet/);
    assert.match(cards[3].light, /No projects yet/);
    assert.deepEqual(parseProfileConfig({ name: " Example ", stats: [{ label: "Count", value: 0 }] }).stats, [{ label: "Count", value: "0" }]);
  });

  it("keeps untrusted markup as inert text, including validator-like strings", () => {
    const unsafe = '<script onload="evil()"> javascript: @import abc & <image href="https://example.invalid"> 😀';
    const cards = generateProfileCards({
      name: unsafe,
      headline: unsafe,
      bio: unsafe,
      stats: [{ label: "<img>", value: "A & B" }],
      stack: ["<script>"],
      projects: [{ name: 'A "project"', description: unsafe }],
    });
    for (const card of cards) {
      for (const svg of [card.light, card.dark]) {
        assert.ok(validateSvg(svg).githubSafe, svg);
        assert.doesNotMatch(svg, /<script|<image|javascript:|\sonload\s*=|@import/i);
      }
    }
    assert.match(cards[0].light, /&lt;script onload&#61;&quot;evil\(\)&quot;&gt;/);
    assert.match(cards[0].light, /😀/);
    assert.match(cards[1].dark, /A &amp; B/);
    const snippet = buildProfileReadme(cards);
    assert.doesNotMatch(snippet, /<script|<image|<img onload=/i);
    assert.match(snippet, /&quot;evil\(\)&quot;/);
  });

  it("rejects malformed fields and oversized sections", () => {
    assert.throws(() => generateProfileCards(null), /must be an object/);
    assert.throws(() => generateProfileCards({}), /name/);
    assert.throws(() => generateProfileCards({ name: "   " }), /name/);
    assert.throws(() => generateProfileCards({ name: "x\u0000" }), /invalid XML/);
    assert.throws(() => generateProfileCards({ name: "x\ud800" }), /invalid XML/);
    assert.throws(() => generateProfileCards({ ...config, stack: Array(9).fill("JS") }), /stack/);
    assert.throws(() => generateProfileCards({ ...config, headline: 42 }), /headline/);
    assert.throws(() => generateProfileCards({ ...config, stats: [{ label: "N", value: Infinity }] }), /stats\[0\]\.value/);
    assert.throws(() => generateProfileCards({ ...config, projects: [null] }), /projects\[0\]/);
    assert.throws(() => generateProfileCards({ ...config, bio: "a".repeat(281) }), /bio/);
  });

  it("uses full-width rows and paired narrow cards with encoded local image paths", () => {
    const cards = generateProfileCards(config);
    const snippet = buildProfileReadme(cards, "assets/profile images & cards");
    assert.equal((snippet.match(/<picture>/g) ?? []).length, 4);
    assert.equal((snippet.match(/<p align="center">/g) ?? []).length, 3);
    assert.equal((snippet.match(/width="350"/g) ?? []).length, 2);
    assert.equal((snippet.match(/width="720"/g) ?? []).length, 2);
    for (const card of cards) {
      for (const theme of ["light", "dark"]) {
        assert.ok(snippet.includes(`srcset="assets/profile%20images%20%26%20cards/${card.id}-${theme}.svg"`));
      }
      assert.ok(snippet.includes(`src="assets/profile%20images%20%26%20cards/${card.id}-light.svg"`));
    }
    assert.throws(() => buildProfileReadme(cards, "//example.invalid"), /must be relative/);
  });
});

describe("profile CLI", () => {
  const cli = path.resolve("dist/cli.js");
  const run = (cwd: string, ...args: string[]) =>
    spawnSync(process.execPath, [cli, ...args], { cwd, encoding: "utf8" });

  it("writes all eight assets and a paste-ready snippet from local JSON", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wp-profile-"));
    try {
      fs.writeFileSync(path.join(dir, "profile.json"), JSON.stringify(config));
      const result = run(dir, "profile", "profile.json", "-o", "assets/my cards");
      assert.equal(result.status, 0, result.stderr);
      assert.match(result.stderr, /Generated 8/);
      const cards = generateProfileCards(config);
      assert.equal(result.stdout.trim(), buildProfileReadme(cards, "assets/my cards"));
      const target = path.join(dir, "assets", "my cards");
      assert.equal(fs.readdirSync(target).length, 8);
      for (const card of cards) {
        for (const theme of ["light", "dark"] as const) {
          const name = `${card.id}-${theme}.svg`;
          assert.equal(fs.readFileSync(path.join(target, name), "utf8"), card[theme]);
          assert.equal(run(dir, "validate", path.join(target, name)).status, 0);
        }
      }
      const again = run(dir, "profile", "profile.json", "-o", "assets/my cards");
      assert.equal(again.status, 0, again.stderr);
      assert.equal(again.stdout, result.stdout);
      assert.equal(run(dir, "profile", "profile.json").status, 0);
      assert.equal(fs.readdirSync(path.join(dir, "profile")).length, 8);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("fails before writing files for invalid snapshots and preserves input collisions", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wp-profile-invalid-"));
    try {
      fs.writeFileSync(path.join(dir, "invalid.json"), '{"name": 12}');
      assert.notEqual(run(dir, "profile", "invalid.json").status, 0);
      assert.equal(fs.existsSync(path.join(dir, "profile")), false);
      fs.writeFileSync(path.join(dir, "invalid.json"), "{");
      assert.notEqual(run(dir, "profile", "invalid.json").status, 0);
      assert.equal(fs.existsSync(path.join(dir, "profile")), false);
      const original = JSON.stringify(config);
      fs.writeFileSync(path.join(dir, "hero-light.svg"), original);
      assert.notEqual(run(dir, "profile", "hero-light.svg", "-o", ".").status, 0);
      assert.equal(fs.readFileSync(path.join(dir, "hero-light.svg"), "utf8"), original);
      assert.equal(fs.existsSync(path.join(dir, "hero-dark.svg")), false);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
