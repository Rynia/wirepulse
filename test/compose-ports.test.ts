import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { convertComposeToWirepulse } from "../src/index.js";

describe("compose host port badges", () => {
  it("shows the default of ${VAR:-default} and ${VAR-default}", () => {
    const wp = convertComposeToWirepulse(`services:
  web:
    image: nginx
    ports:
      - "\${WEB_PORT:-8080}:80"
  db:
    image: postgres
    ports:
      - target: 5432
        published: \${DB_PORT:-5432}
  api:
    image: node
    ports:
      - "\${API_PORT-3000}:80"
`);
    assert.ok(wp.includes(':8080"'), wp);
    assert.ok(wp.includes(':5432"'), wp);
    assert.ok(wp.includes(':3000"'), wp);
    assert.ok(!wp.includes(":-8080"));
  });

  it("keeps a variable without a default whole, as before", () => {
    const wp = convertComposeToWirepulse(`services:
  api:
    image: node
    ports:
      - "\${API_PORT}:3000"
`);
    assert.ok(wp.includes('badge=":${API_PORT}"'), wp);
  });

  it("does not split ${VAR:?message} in the middle", () => {
    const wp = convertComposeToWirepulse(`services:
  api:
    image: node
    ports:
      - "\${API_PORT:?missing port}:3000"
`);
    assert.ok(wp.includes('badge=":${API_PORT:?missing port}"'), wp);
  });

  it("keeps plain, IP-bound and IPv6-bound ports as before", () => {
    const wp = convertComposeToWirepulse(`services:
  plain:
    image: nginx
    ports:
      - "8080:80"
  bound:
    image: nginx
    ports:
      - "127.0.0.1:8081:80"
  v6:
    image: nginx
    ports:
      - "[::1]:8082:80"
`);
    assert.ok(wp.includes('"plain"'), wp);
    assert.ok(wp.includes('badge=":8080"'), wp);
    assert.ok(wp.includes('badge=":8081"'), wp);
    assert.ok(wp.includes('badge=":8082"'), wp);
  });
});
