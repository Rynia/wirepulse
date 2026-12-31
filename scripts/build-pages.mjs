import fs from "node:fs";
import path from "node:path";
import { buildStudioHtml, TEMPLATES, VERSION } from "../dist/index.js";

const root = process.cwd();
const distDir = path.join(root, "dist");
const docsDir = path.join(root, "docs");
const appDir = path.join(docsDir, "app");

fs.mkdirSync(appDir, { recursive: true });

// Copy strictly browser-safe compiled ESM modules (zero Node.js built-ins)
const browserModules = [
  "browser-core.js",
  "icons.js",
  "layout.js",
  "mermaid.js",
  "parser.js",
  "renderer.js",
  "repo-analyzer.js",
  "sequence-layout.js",
  "templates.js",
  "text-metrics.js",
  "themes.js",
  "types.js",
  "validator.js",
  "workspaces.js",
];

// The motion engine is browser-safe as a whole; its folder structure must survive the copy.
for (const file of fs.readdirSync(path.join(distDir, "motion"), { recursive: true })) {
  if (file.endsWith(".js")) browserModules.push(path.join("motion", file));
}

for (const file of browserModules) {
  const src = path.join(distDir, file);
  const dst = path.join(appDir, file);
  if (!fs.existsSync(src)) {
    throw new Error(`Missing compiled module: ${src}. Run \`npm run build\` first.`);
  }
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(src, dst);
}

const html = buildStudioHtml({
  initialSource: TEMPLATES[0].source,
  canSaveToDisk: false,
  version: VERSION,
  mode: "static",
  moduleImportPath: "./app/browser-core.js",
});

fs.writeFileSync(path.join(docsDir, "index.html"), html, "utf8");
fs.writeFileSync(path.join(docsDir, ".nojekyll"), "", "utf8");

console.log(`✔ Built standalone GitHub Pages Studio → ${path.join(docsDir, "index.html")}`);
