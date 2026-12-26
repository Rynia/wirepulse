import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { convertComposeWithWarnings, parseDiagram } from "../src/index.js";

const SERVICES = `  cache:
    image: redis:7
  metrics:
    image: prom/prometheus
  migrate:
    image: flyway/flyway
  events:
    image: rabbitmq:4
`;

/** Import an `api` service with the given `depends_on` body and read its edges back from the `.wp` source. */
function importApi(dependsOn: string) {
  const { source, warnings } = convertComposeWithWarnings(
    `services:\n  api:\n    image: node:22\n    depends_on:\n${dependsOn}${SERVICES}`
  );
  const { spec, errors } = parseDiagram(source);
  assert.deepEqual(errors, []);
  return { warnings, edges: spec.edges.map((e) => `${e.to}: ${e.label} [${e.flow}]`) };
}

describe("compose optional depends_on entries", () => {
  it("labels multi-line required: false entries and draws them dashed", () => {
    const { edges, warnings } = importApi(`      cache:
        condition: service_started
        required: false
      metrics:
        required: false # not needed locally
        condition: service_healthy
      migrate:
        condition: service_completed_successfully
        required: "false"
      events:
        required: 'false'
`);
    assert.deepEqual(warnings, []);
    assert.deepEqual(edges, [
      "cache: optional [dash]",
      "metrics: healthy (optional) [dash]",
      "migrate: completed successfully (optional) [dash]",
      "events: optional [dash]",
    ]);
  });

  it("labels inline required: false entries the same way", () => {
    const { edges, warnings } = importApi(`      cache: { condition: service_started, required: false }
      metrics: { condition: service_healthy, required: "false" }
      migrate: { required: 'false', condition: service_completed_successfully }
      events: { required: false }
`);
    assert.deepEqual(warnings, []);
    assert.deepEqual(edges, [
      "cache: optional [dash]",
      "metrics: healthy (optional) [dash]",
      "migrate: completed successfully (optional) [dash]",
      "events: optional [dash]",
    ]);
  });

  it("keeps required: true entries as they were", () => {
    const { edges, warnings } = importApi(`      cache:
        condition: service_started
        required: true
      metrics: { condition: service_healthy, required: "true" }
      migrate: { condition: service_completed_successfully, required: true }
      events: { required: true }
`);
    assert.deepEqual(warnings, []);
    assert.deepEqual(edges, [
      "cache: cache [dash]",
      "metrics: healthy [packet]",
      "migrate: completed successfully [packet]",
      "events: events [pulse]",
    ]);
  });

  it("marks a dependency optional only for the service that says so", () => {
    const { source, warnings } = convertComposeWithWarnings(`services:
  api:
    image: node:22
    depends_on:
      db: { condition: service_healthy, required: false }
  worker:
    image: node:22
    depends_on:
      db: { condition: service_healthy }
  db:
    image: postgres:17
`);
    assert.deepEqual(warnings, []);
    assert.match(source, /^api -> db "healthy \(optional\)" flow=dash /m);
    assert.match(source, /^worker -> db "healthy" flow=packet /m);
  });

  it("still warns when required is not a boolean", () => {
    const { edges, warnings } = importApi(`      cache:
        required: maybe
      metrics: { condition: service_healthy, required: maybe }
`);
    assert.deepEqual(
      warnings.map((w) => [w.line, w.message]),
      [
        [6, "`depends_on` option `required` is not represented in the diagram"],
        [7, "`depends_on` option `required` is not represented in the diagram"],
      ]
    );
    assert.deepEqual(edges, ["cache: cache [dash]", "metrics: healthy [packet]"]);
  });

  it("lets import --strict accept required: false but not a typo", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wirepulse-compose-optional-"));
    const cli = path.resolve("dist", "cli.js");
    const run = (required: string) => {
      const compose = path.join(dir, "compose.yaml");
      fs.writeFileSync(
        compose,
        `services:\n  api:\n    image: node\n    depends_on:\n      db:\n        required: ${required}\n  db:\n    image: postgres\n`
      );
      return spawnSync(process.execPath, [cli, "import", compose, "-o", path.join(dir, "stack.wp"), "--strict"], {
        encoding: "utf8",
      });
    };
    try {
      const ok = run("false");
      assert.equal(ok.status, 0, ok.stderr);
      const typo = run("maybe");
      assert.equal(typo.status, 1);
      assert.match(typo.stderr, /`depends_on` option `required`/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
