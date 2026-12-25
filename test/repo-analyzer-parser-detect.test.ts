import test from "node:test";
import assert from "node:assert/strict";
import { generateWirepulseFromSnapshot } from "../src/repo-analyzer.js";

test("does not detect DSL / AST Parser from filenames merely containing 'ast'", () => {
  const svg = generateWirepulseFromSnapshot({
    name: "shop",
    files: [
      "src/broadcast.ts",
      "src/components/Toast.tsx",
      "src/components/LastSeen.tsx",
      "fastapi_app.py",
      "src/renderRow.ts",
    ],
    packageJson: { name: "shop", dependencies: { react: "1" } },
  });

  assert.doesNotMatch(svg, /DSL \/ AST Parser/);
  assert.doesNotMatch(svg, /Compiler Engine/);
  assert.match(svg, /shop Core/);
});

test("still detects parser/ast files when ast is a standalone segment or parser/lexer is present", () => {
  for (const parserFile of ["src/ast.ts", "src/ast/index.ts", "src/json-ast.ts", "src/parser.ts", "src/lexer.ts"]) {
    const svg = generateWirepulseFromSnapshot({
      name: "dsl",
      files: [parserFile, "src/renderer.ts"],
      packageJson: { name: "dsl" },
    });
    assert.match(svg, /DSL \/ AST Parser/, `Expected parser component for ${parserFile}`);
    assert.match(svg, /Compiler Engine/, `Expected compiler component for ${parserFile}`);
  }
});
