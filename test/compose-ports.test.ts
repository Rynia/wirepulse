import test from "node:test";
import assert from "node:assert/strict";
import { convertComposeToWirepulse } from "../src/compose.js";

test("extracts default host port from ${VAR:-default} and ${VAR-default} in short and long syntax", () => {
  const dsl = convertComposeToWirepulse(`
services:
  web:
    image: nginx
    ports:
      - "\${WEB_PORT:-8080}:80"
  api:
    image: node:20
    ports:
      - "\${API_PORT-3000}:3000"
  db:
    image: postgres
    ports:
      - target: 5432
        published: \${DB_PORT:-5432}
`);
  assert.match(dsl, /node web .*badge=":8080"/);
  assert.match(dsl, /node api .*badge=":3000"/);
  assert.match(dsl, /node db .*badge=":5432"/);
});

test("keeps ${VAR} and ${VAR:?message} intact and preserves plain/IP/IPv6 ports", () => {
  const dsl = convertComposeToWirepulse(`
services:
  a:
    image: nginx
    ports:
      - "\${API_PORT}:3000"
  b:
    image: nginx
    ports:
      - "\${REQ_PORT:?missing port}:8080"
  c:
    image: nginx
    ports:
      - "127.0.0.1:9000:80"
  d:
    image: nginx
    ports:
      - "[::1]:7070:80"
`);
  assert.match(dsl, /node a .*badge=":\$\{API_PORT\}"/);
  assert.match(dsl, /node b .*badge=":\$\{REQ_PORT:\?missing port\}"/);
  assert.match(dsl, /node c .*badge=":9000"/);
  assert.match(dsl, /node d .*badge=":7070"/);
});
