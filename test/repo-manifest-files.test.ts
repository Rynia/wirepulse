import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { analyzeGitHubRepo } from "../src/repo-analyzer.js";
import { buildLocalSnapshot } from "../src/repo-local.js";

const COMPOSE_BODY = "services:\n  db:\n    image: postgres\n";

function fakeRepoFetch(files: Record<string, string>, requested: string[]): typeof fetch {
  return (async (url: string | URL | Request) => {
    const href = String(url);
    requested.push(href);
    if (href.includes("/git/trees/")) return new Response(JSON.stringify({ tree: Object.keys(files).map((p) => ({ path: p })) }));
    if (href.startsWith("https://api.github.com")) return new Response(JSON.stringify({ name: "demo", default_branch: "main" }));
    const name = Object.keys(files).find((p) => href.endsWith(`/${p}`));
    return name !== undefined ? new Response(files[name]) : new Response("", { status: 404 });
  }) as typeof fetch;
}

function fakeFetch(file: string, requested: string[]): typeof fetch {
  return (async (url: string | URL | Request) => {
    const href = String(url);
    requested.push(href);
    if (href.includes("/git/trees/")) return new Response(JSON.stringify({ tree: [{ path: file }] }));
    if (href.startsWith("https://api.github.com")) return new Response(JSON.stringify({ name: "demo", default_branch: "main" }));
    const body = file === "Cargo.toml" ? '[dependencies]\naxum = "0.7"\n' : COMPOSE_BODY;
    return href.endsWith(`/${file}`) ? new Response(body) : new Response("", { status: 404 });
  }) as typeof fetch;
}

test("remote and local analysis read Cargo.toml and every supported Compose filename", async () => {
  // Remote: Cargo.toml must be requested with its exact tree path.
  const cargoRequests: string[] = [];
  const cargo = await analyzeGitHubRepo("owner/demo", { fetchImpl: fakeFetch("Cargo.toml", cargoRequests) });
  assert.ok(
    cargoRequests.some((u) => u.endsWith("/Cargo.toml")),
    `expected a request ending in /Cargo.toml, got ${JSON.stringify(cargoRequests)}`
  );
  assert.match(cargo.source, /Axum/i, "Cargo.toml with axum should produce the Rust service node");

  // Remote: all four Compose filenames are read.
  for (const file of ["docker-compose.yml", "compose.yml", "compose.yaml", "docker-compose.yaml"]) {
    const { source } = await analyzeGitHubRepo("owner/demo", { fetchImpl: fakeFetch(file, []) });
    assert.match(source, /postgres/i, `remote analysis missed ${file}`);
  }

  // Local: docker-compose.yaml is read.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wirepulse-compose-"));
  try {
    fs.writeFileSync(path.join(dir, "docker-compose.yaml"), COMPOSE_BODY);
    const snapshot = await buildLocalSnapshot(dir, { workspaces: false });
    assert.equal(snapshot.dockerComposeText, COMPOSE_BODY, "local analysis missed docker-compose.yaml");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("Compose precedence: docker-compose.yml, compose.yml, compose.yaml, docker-compose.yaml", async () => {
  const bodies: Record<string, string> = {
    "docker-compose.yml": "services:\n  db:\n    image: postgres\n",
    "compose.yml": "services:\n  cache:\n    image: redis\n",
    "compose.yaml": "services:\n  doc:\n    image: mongo\n",
    "docker-compose.yaml": "services:\n  bus:\n    image: rabbitmq\n",
  };
  const cases: Array<[string[], RegExp]> = [
    [["docker-compose.yml", "compose.yml", "compose.yaml", "docker-compose.yaml"], /postgres/i],
    [["compose.yml", "compose.yaml", "docker-compose.yaml"], /redis/i],
    [["compose.yaml", "docker-compose.yaml"], /mongo/i],
    [["docker-compose.yaml"], /rabbitmq/i],
  ];
  for (const [names, expected] of cases) {
    const files = Object.fromEntries(names.map((n) => [n, bodies[n]]));
    const { source } = await analyzeGitHubRepo("owner/demo", { fetchImpl: fakeRepoFetch(files, []) });
    assert.match(source, expected, `remote precedence wrong for ${names.join(", ")}`);
  }

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wirepulse-precedence-"));
  try {
    // An empty docker-compose.yml must not shadow a non-empty compose.yml.
    fs.writeFileSync(path.join(dir, "docker-compose.yml"), "");
    fs.writeFileSync(path.join(dir, "compose.yml"), bodies["compose.yml"]);
    fs.writeFileSync(path.join(dir, "docker-compose.yaml"), bodies["docker-compose.yaml"]);
    const snapshot = await buildLocalSnapshot(dir, { workspaces: false });
    assert.equal(snapshot.dockerComposeText, bodies["compose.yml"], "local precedence wrong: empty file shadowed compose.yml");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
