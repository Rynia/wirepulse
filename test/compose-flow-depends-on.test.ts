import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { convertComposeWithWarnings } from "../src/compose.js";
import type { ImportWarning } from "../src/types.js";

describe("compose nested flow-style depends_on", () => {
  it("parses single-line nested flow-style depends_on equivalently to block style", () => {
    const flowYaml = `
services:
  api:
    image: node:20
    depends_on: {db: {condition: service_healthy, required: false}, cache: {condition: service_started}}
  db:
    image: postgres:16
  cache:
    image: redis:7
`;
    const blockYaml = `
services:
  api:
    image: node:20
    depends_on:
      db:
        condition: service_healthy
        required: false
      cache:
        condition: service_started
  db:
    image: postgres:16
  cache:
    image: redis:7
`;
    const flow = convertComposeWithWarnings(flowYaml);
    const block = convertComposeWithWarnings(blockYaml);
    assert.deepEqual(flow.warnings, []);
    assert.equal(flow.source, block.source);
    assert.match(flow.source, /api -> db "healthy \(optional\)" flow=dash/);
    assert.match(flow.source, /api -> cache "cache" flow=dash/);
  });

  it("handles single- and double-quoted keys and values", () => {
    const yaml = `
services:
  web:
    image: node:20
    depends_on: {"db": {"condition": "service_healthy", "required": false}, 'queue': {'condition': 'service_completed_successfully'}}
  db:
    image: postgres:16
  queue:
    image: rabbitmq:3
`;
    const result = convertComposeWithWarnings(yaml);
    assert.deepEqual(result.warnings, []);
    assert.match(result.source, /web -> db "healthy \(optional\)" flow=dash/);
    assert.match(result.source, /web -> queue "completed successfully" flow=pulse/);
  });

  it("emits line-numbered warnings for missing closing braces and unsupported options", () => {
    const unclosedYaml = `
services:
  api:
    image: node:20
    depends_on: {db: {condition: service_healthy
  db:
    image: postgres:16
`;
    const unclosed = convertComposeWithWarnings(unclosedYaml);
    assert.ok(unclosed.warnings.some((w: ImportWarning) => w.line === 5 && /Unclosed|multi-line/i.test(w.message)));

    const unsupportedYaml = `
services:
  api:
    image: node:20
    depends_on: {db: {condition: service_healthy, restart: true}}
  db:
    image: postgres:16
`;
    const unsupported = convertComposeWithWarnings(unsupportedYaml);
    assert.equal(unsupported.warnings.length, 1);
    assert.equal(unsupported.warnings[0]?.line, 5);
    assert.match(unsupported.warnings[0]?.message ?? "", /`restart`/);
  });

  it("keeps reading edges in multi-line flow depends_on and avoids treating << as a service", () => {
    const multilineYaml = `
services:
  api:
    image: node:20
    depends_on: {
      db: {condition: service_healthy},
      cache: {condition: service_started}
    }
  db:
    image: postgres:16
  cache:
    image: redis:7
`;
    const multi = convertComposeWithWarnings(multilineYaml);
    assert.match(multi.source, /api -> db "healthy" flow=packet/);
    assert.match(multi.source, /api -> cache/);
    assert.ok(multi.warnings.some((w: ImportWarning) => w.line === 5 && /partly supported/i.test(w.message)));

    const mergeYaml = `
services:
  api:
    image: node:20
    depends_on: {<<: *deps, db: {condition: service_healthy}}
  db:
    image: postgres:16
`;
    const merged = convertComposeWithWarnings(mergeYaml);
    assert.match(merged.source, /api -> db "healthy" flow=packet/);
    assert.ok(!merged.warnings.some((w: ImportWarning) => /undefined service.*<</i.test(w.message)));
    assert.ok(merged.warnings.some((w: ImportWarning) => /<</.test(w.message)));
  });

  it("reuses undefined-service warning and --strict exit behavior", () => {
    const yaml = `
services:
  api:
    image: node:20
    depends_on: {missing_db: {condition: service_healthy}}
`;
    const res = convertComposeWithWarnings(yaml);
    assert.ok(res.warnings.some((w: ImportWarning) => w.line === 5 && /missing_db/.test(w.message)));

    const dir = mkdtempSync(join(tmpdir(), "wirepulse-flow-strict-"));
    try {
      const file = join(dir, "compose.yml");
      writeFileSync(file, yaml, "utf8");
      assert.throws(() => {
        execFileSync(process.execPath, ["dist/cli.js", "import", file, "--strict"], {
          stdio: "pipe",
        });
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
