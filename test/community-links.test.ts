import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { compileDiagram } from "../src/index.js";
import { buildStudioHtml } from "../src/studio-html.js";

const read = (file: string): string => fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n");
const DISCORD = "https://ryniastudios.com.tr/discord/github";

describe("README motion showcase", () => {
  it("shows source that draws the committed SVG, with an honest line count", () => {
    const match = /View the (\d+) lines of plain text[^\n]*\n\n {2}```yaml\n([\s\S]*?)\n {2}```/.exec(read("README.md"));
    assert.ok(match, "README source block");
    const source = match[2].replace(/^ {2}/gm, "") + "\n";
    assert.equal(source.split("\n").filter(Boolean).length, Number(match[1]));

    // The embedded copy of the source differs (the .wp file has comments); the drawing must not.
    const drawing = (svg: string): string => {
      const stripped = svg.replace(/<!-- wirepulse:source:base64 [^>]*-->/g, "");
      assert.notEqual(stripped, svg, "embedded source removed");
      return stripped;
    };
    assert.equal(drawing(compileDiagram(source).svg), drawing(read("examples/ai-agent-cascade.svg")));
  });
});

describe("Studio share link", () => {
  for (const mode of ["server", "static"] as const) {
    const html = buildStudioHtml({ initialSource: 'node a "A"', canSaveToDisk: false, version: "test", mode, apiToken: "t" });

    it(`appears in the toast after an SVG download or snippet copy (${mode})`, () => {
      assert.ok(html.includes(`shareLink.href = '${DISCORD}';`));
      assert.match(html, /shareLink\.target = '_blank';\s*shareLink\.rel = 'noopener noreferrer';/);
      assert.match(html, /showToast\('Your SVG is ready', 'share'\)/);
      assert.match(html, /return copyText\(text, toastMsg, '[^']+', 'share'\)/);
    });

    it(`stays out of warnings, errors and other toasts (${mode})`, () => {
      assert.equal(html.match(/'share'\)/g)?.length, 3); // showToast's own check, download, copy
      assert.match(html, /PAUSED, non-animated architecture\.svg[^\n]*'warn'\)/);
    });
  }
});
