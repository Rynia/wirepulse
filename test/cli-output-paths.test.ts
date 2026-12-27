import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it, type TestContext } from "node:test";

const cli = path.resolve("dist/cli.js");
const diagram = 'title: Example\nnode a "Inbox"\nnode b "Archive"\na -> b "save"\n';
const mermaid = "flowchart LR\n  A[Inbox] --> B[Archive]\n";

function workspace(t: TestContext) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wirepulse-output-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function run(dir: string, ...args: string[]) {
  const result = spawnSync(process.execPath, [cli, ...args], { cwd: dir, encoding: "utf8", timeout: 5000 });
  assert.ifError(result.error);
  assert.equal(result.signal, null);
  return result;
}

function expectRefusal(dir: string, output: string, ...args: string[]) {
  const input = path.resolve(dir, args[1]);
  const original = fs.readFileSync(input);
  const result = run(dir, ...args);
  assert.ok(fs.readFileSync(input).equals(original), "the input was changed");
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /input/i);
  assert.ok(result.stderr.includes(output), result.stderr);
}

describe("CLI input protection", () => {
  for (const args of [
    ["import", "a.wp"],
    ["import", "a.mmd", "-o", "a.mmd"],
    ["build", "a.svg"],
    ["build", "a.wp", "-o", "a.wp"],
    ["build", "a.wp", "-o", "./sub/../a.wp"],
    ["watch", "a.wp", "-o", "a.wp"],
  ]) {
    it(`refuses ${args.join(" ")}`, (t) => {
      const dir = workspace(t);
      fs.writeFileSync(path.join(dir, args[1]), args[1].endsWith(".mmd") ? mermaid : diagram);
      expectRefusal(dir, args[1], ...args);
    });
  }

  it("checks absolute paths on either side and follows hard links", (t) => {
    const dir = workspace(t);
    const input = path.join(dir, "a.wp");
    fs.writeFileSync(input, diagram);
    fs.linkSync(input, path.join(dir, "alias.svg"));
    expectRefusal(dir, "a.wp", "build", "a.wp", "-o", input);
    expectRefusal(dir, "a.wp", "build", input, "-o", "a.wp");
    expectRefusal(dir, "alias.svg", "build", "a.wp", "-o", "alias.svg");
    expectRefusal(dir, "alias.svg", "import", "a.wp", "-o", "alias.svg");
  });

  it("rejects case aliases on case-insensitive filesystems", (t) => {
    const dir = workspace(t);
    fs.writeFileSync(path.join(dir, "a.wp"), diagram);
    if (!fs.existsSync(path.join(dir, "A.WP"))) return t.skip("case-sensitive filesystem");
    expectRefusal(dir, "A.WP", "build", "a.wp", "-o", "A.WP");
  });

  for (const type of ["file", "junction"] as const) {
    it(`follows a ${type} link to the input`, (t) => {
      const dir = workspace(t);
      const source = path.join(dir, "source");
      fs.mkdirSync(source);
      const input = path.join(source, "a.wp");
      fs.writeFileSync(input, diagram);
      try {
        fs.symlinkSync(type === "file" ? input : source, path.join(dir, "alias"), type);
      } catch (err) {
        if (["EPERM", "ENOSYS", "ENOTSUP"].includes((err as NodeJS.ErrnoException).code ?? "")) {
          return t.skip("link creation unavailable");
        }
        throw err;
      }
      const output = type === "file" ? "alias" : path.join("alias", "a.wp");
      expectRefusal(dir, output, "build", input, "-o", output);
    });
  }

  for (const name of ["a-light.svg", "a-dark.svg"]) {
    it(`writes neither variant when ${name} is the input`, (t) => {
      const dir = workspace(t);
      fs.writeFileSync(path.join(dir, name), diagram);
      expectRefusal(dir, name, "build", name, "--light-dark", "-o", "a.svg");
      assert.deepEqual(fs.readdirSync(dir), [name]);
    });
  }

  it("checks the actual variant destinations, not the unused output base", (t) => {
    const dir = workspace(t);
    fs.writeFileSync(path.join(dir, "a.svg"), diagram);
    assert.equal(run(dir, "build", "a.svg", "--light-dark").status, 0);
    assert.equal(fs.readFileSync(path.join(dir, "a.svg"), "utf8"), diagram);
    for (const file of ["a-light.svg", "a-dark.svg"]) {
      assert.match(fs.readFileSync(path.join(dir, file), "utf8"), /<svg/);
    }
  });

  it("still imports, builds and replaces a separate SVG", (t) => {
    const dir = workspace(t);
    fs.writeFileSync(path.join(dir, "a.mmd"), mermaid);
    assert.equal(run(dir, "import", "a.mmd").status, 0);
    assert.equal(run(dir, "build", "a.wp").status, 0);
    const output = path.join(dir, "a.svg");
    const svg = fs.readFileSync(output, "utf8");
    assert.match(svg, /<svg/);
    fs.writeFileSync(output, "replace me");
    assert.equal(run(dir, "build", "a.wp").status, 0);
    assert.equal(fs.readFileSync(output, "utf8"), svg);
  });
});
