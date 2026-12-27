import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { compileDiagram, handleMcpRequest, THEME_NAMES } from "../src/index.js";

const SOURCE = 'theme: paper\nnode a "A"\nnode b "B"\na -> b\n';

function compile(args: Record<string, unknown>): { isError: boolean; text: string } {
  const res = handleMcpRequest({
    jsonrpc: "2.0",
    id: 1,
    method: "tools/call",
    params: { name: "compile_diagram", arguments: { source: SOURCE, ...args } },
  });
  const result = res?.result as { isError?: boolean; content: Array<{ text: string }> };
  return { isError: result.isError ?? false, text: result.content[0].text };
}

describe("MCP compile_diagram theme argument", () => {
  it("rejects unknown names and non-string values", () => {
    for (const theme of ["nrod", "dark", " nord ", 123, false, ["nord"], {}]) {
      const { isError, text } = compile({ theme });
      assert.equal(isError, true, JSON.stringify(theme));
      assert.ok(text.includes(JSON.stringify(theme)), text);
      assert.ok(text.includes(THEME_NAMES.join(", ")), text);
    }
  });

  it("writes nothing to outPath when the theme is invalid", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "wp-mcp-theme-"));
    const outPath = path.join(tmpDir, "nested", "diagram.svg");
    try {
      assert.equal(compile({ theme: "nrod", outPath }).isError, true);
      assert.deepEqual(fs.readdirSync(tmpDir), []);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("matches valid names case-insensitively", () => {
    const expected = compile({ theme: "nord" });
    assert.equal(expected.isError, false);
    assert.notEqual(expected.text, compile({}).text);
    for (const theme of ["Nord", "NORD"]) {
      assert.deepEqual(compile({ theme }), expected);
    }
  });

  it("keeps the source theme when the argument is omitted, null or empty", () => {
    const expected = compileDiagram(SOURCE).svg;
    for (const args of [{}, { theme: null }, { theme: "" }]) {
      assert.deepEqual(compile(args), { isError: false, text: expected });
    }
  });
});
