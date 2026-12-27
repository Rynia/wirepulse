import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildStudioHtml } from "../src/studio-html.js";

const opts = { initialSource: 'node a "A"', canSaveToDisk: false, version: "test" };
const pages = {
  server: buildStudioHtml({ ...opts, mode: "server", apiToken: "t" }),
  static: buildStudioHtml({ ...opts, mode: "static" }),
};

function inlineScript(html: string): string {
  const match = /<script type="module">([\s\S]*?)<\/script>/.exec(html);
  assert.ok(match, "inline module script");
  return match[1];
}

/** Pulls the emitted copyText() out of the page so its behavior can run against stubs. */
function loadCopyText(html: string, navigator: unknown) {
  const source = /async function copyText\([\s\S]*?\n    \}/.exec(inlineScript(html))?.[0];
  assert.ok(source, "copyText");
  const toasts: [string, string | undefined][] = [];
  const showToast = (msg: string, kind?: string) => toasts.push([msg, kind]);
  const copyText = new Function("navigator", "showToast", `return ${source};`)(navigator, showToast) as (
    text: string,
    ok: string,
    fail: string
  ) => Promise<boolean>;
  return { copyText, toasts };
}

describe("Studio stabilization", () => {
  for (const [mode, html] of Object.entries(pages)) {
    describe(`${mode} page`, () => {
      it("emits a script that parses", () => {
        const body = inlineScript(html).replace(/^\s*import .*$/m, "");
        assert.doesNotThrow(() => new Function(`return async () => {${body}}`));
      });

      it("reports success only after the clipboard write resolves", async () => {
        let release!: () => void;
        const written = new Promise<void>((resolve) => (release = resolve));
        const { copyText, toasts } = loadCopyText(html, { clipboard: { writeText: () => written } });
        const result = copyText("x", "ok", "failed");
        assert.deepEqual(toasts, []);
        release();
        assert.equal(await result, true);
        assert.deepEqual(toasts, [["ok", undefined]]);
      });

      it("reports an error when the write is rejected or the API is missing", async () => {
        for (const navigator of [{ clipboard: { writeText: () => Promise.reject(new Error("denied")) } }, {}]) {
          const { copyText, toasts } = loadCopyText(html, navigator);
          assert.equal(await copyText("x", "ok", "failed"), false);
          assert.deepEqual(toasts, [["failed", "error"]]);
        }
      });

      it("routes every clipboard write through copyText", () => {
        assert.equal(inlineScript(html).match(/clipboard\??\.writeText/g)?.length, 1);
      });

      it("zooms by layout width and maps drags through the screen matrix", () => {
        assert.doesNotMatch(html, /svgContainer\.style\.transform/);
        assert.match(html, /getScreenCTM\(\)\.inverse\(\)/);
        assert.doesNotMatch(html, /clientX - startX/);
      });

      it("keeps the copy menu out of the top bar's clipping box", () => {
        assert.match(html, /\.copy-menu-items \{[^}]*position: fixed;/);
      });

      it("uses native dialogs with labelled fields and exposes toggle state", () => {
        assert.equal(html.match(/<dialog id="(repo|mermaid)-modal" class="modal" aria-labelledby=/g)?.length, 2);
        assert.equal(inlineScript(html).match(/Modal\.showModal\(\)/g)?.length, 2);
        assert.match(html, /<input id="repo-input"[^>]* aria-label=/);
        assert.match(html, /<textarea id="mermaid-input"[^>]* aria-label=/);
        assert.match(html, /id="btn-gh-dark" aria-pressed="true"/);
        assert.match(html, /id="btn-icons" aria-expanded="false" aria-controls="icon-drawer"/);
        assert.match(html, /prefers-reduced-motion: reduce/);
      });

      it("warns on paused exports and releases the WebM URL", () => {
        assert.match(html, /currentSvgPaused = payload\.paused;/);
        assert.match(html, /PAUSED, non-animated architecture\.svg/);
        assert.match(html, /a\.download = 'architecture\.webm';\s*a\.click\(\);\s*URL\.revokeObjectURL\(a\.href\);/);
      });
    });
  }
});
