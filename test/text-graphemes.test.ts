import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { estimateTextWidth, truncateToWidth, wrapLabel } from "../src/text-metrics.js";

const family = "👨‍👩‍👧‍👦";
const flags = "🇹🇷🇩🇪🇯🇵";
const accent = "x\u0302";

describe("grapheme-aware labels", () => {
  it("counts one em per emoji cluster and ignores standalone marks", () => {
    for (const emoji of ["🚀", family, "❤️", "🇹🇷", "👍🏽", "1️⃣"]) {
      assert.equal(estimateTextWidth(emoji, 100), 100, emoji);
    }
    assert.equal(estimateTextWidth(accent, 100), estimateTextWidth("x", 100));
    assert.equal(estimateTextWidth("\u0302\u200d\ufe0f", 100), 0);
  });

  it("keeps the existing Latin, Turkish and CJK widths", () => {
    assert.equal(estimateTextWidth("Wi-Fi", 100), 251);
    assert.equal(estimateTextWidth("İıŞ", 100), 162);
    assert.equal(estimateTextWidth("東京", 100), 200);
  });

  it("measures whole clusters when deciding whether to shorten a label", () => {
    assert.equal(truncateToWidth(family.repeat(6), 40, 11), family.repeat(3) + "…");
    assert.equal(truncateToWidth(flags, 40, 11), flags);
    assert.equal(truncateToWidth(accent.repeat(40), 40, 11), accent.repeat(5) + "…");
    assert.deepEqual(wrapLabel(family.repeat(4), 200, 13.5, true), [family.repeat(4)]);
  });

  it("trims whitespace only when it forms a whole cluster", () => {
    assert.deepEqual(wrapLabel("  \u0302A  ", 40, 11), [" \u0302A"]);
    assert.deepEqual(wrapLabel("A\u0600 ", 40, 11), ["A\u0600 "]);
    assert.equal(truncateToWidth("A\u0600 WWW", 19, 11), "A\u0600 …");
  });

  it("only cuts at cluster boundaries and reserves space for the ellipsis", () => {
    const parts = ["A", family, "🇩🇪", accent, "👍🏽", "1️⃣", "-\u0302", "Z"];
    const text = parts.join("");
    const prefixes = parts.map((_, i) => parts.slice(0, i + 1).join(""));
    for (const budget of [0, 4, 7, 12, 18, 26, 35, 50, 64, 100]) {
      const shortened = truncateToWidth(text, budget, 11, true);
      assert.ok(estimateTextWidth(shortened, 11, true) <= budget);
      assert.ok(["", "…", text, ...prefixes.map((p) => p + "…")].includes(shortened));

      const lines = wrapLabel(text, budget, 11, true, parts.length);
      assert.equal(lines.join(""), text);
      let prefix = "";
      for (const line of lines) {
        prefix += line;
        assert.ok(prefixes.includes(prefix));
      }
    }
  });
});
