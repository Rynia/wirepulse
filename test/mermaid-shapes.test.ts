import test from "node:test";
import assert from "node:assert/strict";
import { convertMermaidToWirepulse } from "../src/mermaid.js";

test("parses subroutine [[Label]] and double-circle (((Label))) without leaking delimiters", () => {
  const dsl = convertMermaidToWirepulse(`
flowchart LR
  api[API] --> q[[Redis Queue]]
  q --> c(((Stop)))
`);
  assert.match(dsl, /node q "Redis Queue"/);
  assert.doesNotMatch(dsl, /\[Redis Queue\]/);
  assert.match(dsl, /node c "Stop"/);
  assert.doesNotMatch(dsl, /\(Stop\)/);
});

test("supports quoted labels, <br/> sublabels, and preserves existing Mermaid shapes", () => {
  const dsl = convertMermaidToWirepulse(`
flowchart LR
  q[["Worker<br/>Async"]] --> c((("End<br/>State")))
  c --> db[(Postgres)]
  db --> d{Ready?}
  d --> b([Badge])
`);
  assert.match(dsl, /node q "Worker" sub="Async"/);
  assert.match(dsl, /node c "End" sub="State"/);
  assert.match(dsl, /node db "Postgres".*icon=database/);
  assert.match(dsl, /node d "Ready\?"/);
  assert.match(dsl, /node b "Badge"/);
});

test("parses arrows without surrounding spaces and strips trailing semicolons", () => {
  const dsl = convertMermaidToWirepulse(`
flowchart LR;
  api[API]-->db[(Postgres)];
  api-->|auth|cache[Redis];
  api--->worker[Worker];
  client[Browser]<-->api;
  worker-.->queue[SQS];
  endNode[Done];
`);
  assert.match(dsl, /node api "API"/);
  assert.match(dsl, /node db "Postgres"/);
  assert.match(dsl, /node cache "Redis"/);
  assert.match(dsl, /node worker "Worker"/);
  assert.match(dsl, /node client "Browser"/);
  assert.match(dsl, /node queue "SQS"/);
  assert.match(dsl, /node endNode "Done"/);
  assert.doesNotMatch(dsl, /;/);
  assert.match(dsl, /api -> db flow=packet/);
  assert.match(dsl, /api -> cache "auth" flow=packet/);
  assert.match(dsl, /api -> worker flow=packet/);
  assert.match(dsl, /client <-> api flow=packet/);
  assert.match(dsl, /worker -> queue flow=dash/);
});
