import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { discoverWorkspaceDirs, matchWorkspaceGlob } from "../src/index.js";
import { buildLocalSnapshot } from "../src/repo-local.js";

const FILES = ["apps/web", "packages/core", "packages/utils", "packages/legacy", "packages/.template"].map(
  (dir) => `${dir}/package.json`
);

describe("workspace glob matching", () => {
  it("matches every row in the issue table", () => {
    assert.deepEqual(discoverWorkspaceDirs(FILES, ["{apps,packages}/*"]), [
      "apps/web",
      "packages/core",
      "packages/legacy",
      "packages/utils",
    ]);
    assert.deepEqual(discoverWorkspaceDirs(FILES, ["apps/*", "packages/{core,utils}"]), [
      "apps/web",
      "packages/core",
      "packages/utils",
    ]);
    assert.deepEqual(discoverWorkspaceDirs(FILES, ["packages/*", "!packages/{legacy,utils}"]), [
      "packages/core",
    ]);
    assert.deepEqual(discoverWorkspaceDirs(FILES, ["packages/[cu]*"]), [
      "packages/core",
      "packages/utils",
    ]);
    assert.deepEqual(discoverWorkspaceDirs(FILES, ["apps/we?"]), ["apps/web"]);
  });

  it("supports nested braces and braces containing slashes", () => {
    assert.equal(matchWorkspaceGlob("packages/{core,plugins/*}", "packages/core"), true);
    assert.equal(matchWorkspaceGlob("packages/{core,plugins/*}", "packages/plugins/a"), true);
    assert.equal(matchWorkspaceGlob("packages/{core,{plugins,tools}/*}", "packages/tools/cli"), true);
    assert.equal(matchWorkspaceGlob("packages/{core,plugins/**}", "packages/plugins/a/b"), true);
  });

  it("supports character classes with ranges and [!...] negation without matching /", () => {
    assert.equal(matchWorkspaceGlob("packages/[a-c]ore", "packages/core"), true);
    assert.equal(matchWorkspaceGlob("packages/[!cu]*", "packages/legacy"), true);
    assert.equal(matchWorkspaceGlob("packages/[!cu]*", "packages/core"), false);
    assert.equal(matchWorkspaceGlob("packages/[!a]/b", "packages/x/b"), true);
    assert.equal(matchWorkspaceGlob("packages[!a]b", "packages/b"), false);
  });

  it("skips dot-segments for *, ? and ** while allowing explicit dot-segments", () => {
    assert.equal(matchWorkspaceGlob("packages/*", "packages/.template"), false);
    assert.equal(matchWorkspaceGlob("packages/?template", "packages/.template"), false);
    assert.equal(matchWorkspaceGlob("packages/**", "packages/.template"), false);
    assert.equal(matchWorkspaceGlob("packages/**", "packages"), true);
    assert.equal(matchWorkspaceGlob("packages/.template", "packages/.template"), true);
    assert.equal(matchWorkspaceGlob("packages/{.template,core}", "packages/.template"), true);
  });

  it("treats unbalanced {, [ and single-item braces as literal text without throwing", () => {
    assert.equal(matchWorkspaceGlob("packages/{core", "packages/{core"), true);
    assert.equal(matchWorkspaceGlob("packages/{core}", "packages/{core}"), true);
    assert.equal(matchWorkspaceGlob("packages/{core}", "packages/core"), false);
    assert.equal(matchWorkspaceGlob("packages/[core", "packages/[core"), true);
    assert.equal(matchWorkspaceGlob("packages/core}", "packages/core}"), true);
  });

  it("does not backtrack exponentially on stars, globstars, or consecutive braces", () => {
    const startStars = performance.now();
    assert.equal(
      matchWorkspaceGlob(`packages/${"*a".repeat(20)}*b`, `packages/${"a".repeat(200)}`),
      false
    );
    assert.ok(performance.now() - startStars < 1000);

    const startGlobstars = performance.now();
    assert.equal(
      matchWorkspaceGlob(`${"**/a/".repeat(20)}zzz`, Array(60).fill("a").join("/")),
      false
    );
    assert.ok(performance.now() - startGlobstars < 1000);

    const startBraces = performance.now();
    assert.equal(
      matchWorkspaceGlob(`packages/${"{a,b}".repeat(20)}`, `packages/${"a".repeat(20)}`),
      true
    );
    assert.ok(performance.now() - startBraces < 1000);
  });

  it("discovers brace-matched local workspaces identically in buildLocalSnapshot", async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "wirepulse-ws-"));
    try {
      const writePkg = (rel: string, name: string) => {
        const dir = path.join(tmp, rel);
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name }));
      };
      fs.writeFileSync(
        path.join(tmp, "package.json"),
        JSON.stringify({ name: "mono", private: true, workspaces: ["{apps,packages}/*", "!packages/{legacy,utils}"] })
      );
      writePkg("apps/web", "@mono/web");
      writePkg("packages/core", "@mono/core");
      writePkg("packages/utils", "@mono/utils");
      writePkg("packages/legacy", "@mono/legacy");
      writePkg("packages/.template", "@mono/template");

      const snap = await buildLocalSnapshot(tmp, { workspaces: true });
      const foundDirs = (snap.workspacePackages ?? []).map((p) => p.dir);
      assert.deepEqual(foundDirs, ["apps/web", "packages/core"]);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
