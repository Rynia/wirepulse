import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { discoverWorkspaceDirs, matchWorkspaceGlob } from "../src/index.js";
import { buildLocalSnapshot } from "../src/repo-local.js";

describe("workspace globs (issue #68)", () => {
  const files = ["apps/web", "packages/core", "packages/utils", "packages/legacy", "packages/.template"]
    .map((dir) => `${dir}/package.json`);

  it("matches brace alternatives, negation, character classes, and ?", () => {
    assert.deepEqual(discoverWorkspaceDirs(files, ["{apps,packages}/*"]), [
      "apps/web",
      "packages/core",
      "packages/legacy",
      "packages/utils",
    ]);
    assert.deepEqual(discoverWorkspaceDirs(files, ["apps/*", "packages/{core,utils}"]), [
      "apps/web",
      "packages/core",
      "packages/utils",
    ]);
    assert.deepEqual(discoverWorkspaceDirs(files, ["packages/*", "!packages/{legacy,utils}"]), [
      "packages/core",
    ]);
    assert.deepEqual(discoverWorkspaceDirs(files, ["packages/[cu]*"]), [
      "packages/core",
      "packages/utils",
    ]);
    assert.deepEqual(discoverWorkspaceDirs(files, ["apps/we?"]), ["apps/web"]);
  });

  it("supports nested braces and slashes inside brace alternatives", () => {
    assert.equal(matchWorkspaceGlob("packages/{core,plugins/*}", "packages/core"), true);
    assert.equal(matchWorkspaceGlob("packages/{core,plugins/*}", "packages/plugins/a"), true);
    assert.equal(matchWorkspaceGlob("packages/{core,plugins/*}", "packages/plugins/a/b"), false);
    assert.equal(matchWorkspaceGlob("packages/{a,{b,c/*}}", "packages/a"), true);
    assert.equal(matchWorkspaceGlob("packages/{a,{b,c/*}}", "packages/b"), true);
    assert.equal(matchWorkspaceGlob("packages/{a,{b,c/*}}", "packages/c/x"), true);
    assert.equal(matchWorkspaceGlob("packages/{core,plugins/**}", "packages/plugins"), true);
    assert.equal(matchWorkspaceGlob("packages/{core,plugins/**}", "packages/plugins/x/y"), true);
    assert.equal(matchWorkspaceGlob("packages/**", "packages"), true);
    assert.equal(matchWorkspaceGlob("packages/**", "packages/a/b"), true);
    assert.equal(matchWorkspaceGlob("**/a/**/b", "a/b"), true);
    assert.equal(matchWorkspaceGlob("**/a/**/b", "x/a/y/z/b"), true);
  });

  it("supports character class ranges and [!...] negation without matching /", () => {
    assert.equal(matchWorkspaceGlob("packages/[a-c]ore", "packages/core"), true);
    assert.equal(matchWorkspaceGlob("packages/[a-c]ore", "packages/dore"), false);
    assert.equal(matchWorkspaceGlob("packages/[!cu]*", "packages/legacy"), true);
    assert.equal(matchWorkspaceGlob("packages/[!cu]*", "packages/core"), false);
    assert.equal(matchWorkspaceGlob("packages[!a]core", "packages/core"), false);
    assert.equal(matchWorkspaceGlob("packages[!a]core", "packagesxcore"), true);
  });

  it("skips dot-segments for *, ? and ** unless explicitly named", () => {
    assert.equal(matchWorkspaceGlob("packages/*", "packages/.template"), false);
    assert.equal(matchWorkspaceGlob("packages/?template", "packages/.template"), false);
    assert.equal(matchWorkspaceGlob("packages/**", "packages/.template"), false);
    assert.equal(matchWorkspaceGlob("**/a", ".hidden/a"), false);
    assert.equal(matchWorkspaceGlob("packages/.template", "packages/.template"), true);
    assert.equal(matchWorkspaceGlob("packages/.t*", "packages/.template"), true);
    assert.equal(matchWorkspaceGlob("packages/[!x]*", "packages/.template"), false);
    assert.equal(matchWorkspaceGlob("packages/.template", "packages/.other"), false);
  });

  it("treats unbalanced braces/brackets and single-item braces as literal text", () => {
    assert.equal(matchWorkspaceGlob("packages/{core}", "packages/{core}"), true);
    assert.equal(matchWorkspaceGlob("packages/{core}", "packages/core"), false);
    assert.equal(matchWorkspaceGlob("packages/{core,utils", "packages/{core,utils"), true);
    assert.equal(matchWorkspaceGlob("packages/[abc", "packages/[abc"), true);
    assert.equal(matchWorkspaceGlob("packages/[abc", "packages/a"), false);
  });

  it("does not backtrack exponentially on stars, globstars, or consecutive brace groups", () => {
    const t1 = performance.now();
    assert.equal(matchWorkspaceGlob(`packages/${"*a".repeat(20)}*b`, `packages/${"a".repeat(200)}`), false);
    assert.ok(performance.now() - t1 < 1000, "20-star pattern took too long");

    const t2 = performance.now();
    assert.equal(matchWorkspaceGlob(`${"**/a/".repeat(20)}zzz`, Array(60).fill("a").join("/")), false);
    assert.ok(performance.now() - t2 < 1000, "20-globstar pattern took too long");

    const t3 = performance.now();
    assert.equal(matchWorkspaceGlob(`packages/${"{a,b}".repeat(20)}`, `packages/${"a".repeat(20)}`), true);
    assert.equal(matchWorkspaceGlob(`packages/${"{a,b}".repeat(20)}`, `packages/${"c".repeat(20)}`), false);
    assert.ok(performance.now() - t3 < 1000, "20-brace-group pattern took too long");
  });

  it("matches buildLocalSnapshot and discoverWorkspaceDirs for brace patterns", async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "wirepulse-globs-"));
    try {
      const writePkg = (rel: string, name: string) => {
        const dir = path.join(tmp, rel);
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name, version: "1.0.0" }));
      };
      writePkg("apps/web", "web");
      writePkg("packages/core", "core");
      writePkg("packages/utils", "utils");
      writePkg("packages/legacy", "legacy");
      writePkg("packages/.template", "template");
      writePkg("packages/plugins/alpha", "alpha");

      const globs = ["{apps,packages}/*", "packages/{core,plugins/*}", "!packages/{legacy,utils}"];
      fs.writeFileSync(
        path.join(tmp, "package.json"),
        JSON.stringify({ name: "root", private: true, workspaces: globs })
      );

      const snapshot = await buildLocalSnapshot(tmp, { workspaces: true });
      const actual = (snapshot.workspacePackages ?? []).map((p) => p.dir).sort();
      const allManifests = [
        "apps/web/package.json",
        "packages/core/package.json",
        "packages/utils/package.json",
        "packages/legacy/package.json",
        "packages/.template/package.json",
        "packages/plugins/alpha/package.json",
      ];
      const expected = discoverWorkspaceDirs(allManifests, globs);
      assert.deepEqual(actual, expected);
      assert.deepEqual(actual, ["apps/web", "packages/core", "packages/plugins/alpha"]);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
