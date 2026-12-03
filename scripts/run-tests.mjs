import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

function collectTests(dir) {
  if (!fs.existsSync(dir)) return [];
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectTests(full));
    } else if (entry.isFile() && entry.name.endsWith(".test.js")) {
      results.push(full);
    }
  }
  return results;
}

const files = collectTests(path.resolve(process.cwd(), "dist-test", "test"));
if (files.length === 0) {
  console.error("No compiled *.test.js files found in dist-test/test");
  process.exit(1);
}

const res = spawnSync(process.execPath, ["--test", ...files], {
  stdio: "inherit",
});
process.exit(res.status ?? 1);
