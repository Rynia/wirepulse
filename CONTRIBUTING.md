# Contributing to `wirepulse`

Thank you for helping make **`wirepulse`** the best open-source animated architecture diagram tool for GitHub READMEs!

## Need a Hand?

Discuss implementation ideas, ask questions, and meet other contributors on [Discord](https://ryniastudios.com.tr/discord/contribute) (completely optional).

## Working on an Issue

- Leave a brief comment describing your planned approach before starting, and check existing comments or linked PRs to avoid duplicate work.
- To give more contributors a chance, please work on **one `good first issue` at a time**. If there is no progress update within 48 hours, we may reopen the issue for others.
- First-time `wirepulse` contributors are especially welcome.
- Looking for your first issue? [Ask on Discord ↗](https://ryniastudios.com.tr/discord/github) (optional: you never need to join Discord to contribute).

## Local Development

Requirements: **Node.js 20+**

```bash
git clone https://github.com/Rynia/wirepulse.git
cd wirepulse
npm install
npm run lint
npm run build
npm run test:unit
```

Run the Visual Studio locally while developing:

```bash
node dist/cli.js studio
```

## High-Impact Contribution Ideas

- **Importer & Parser Edge Cases:** Fix concrete parsing/interpolation edge cases in Mermaid, Docker Compose, or repository analysis with isolated regression fixtures.
- **SVG Geometry & Accessibility Validation:** Improve edge routing, label placement, and accessibility checks (`aria-labelledby`, `title`/`desc`, reduced-motion safety).
- **CLI & MCP Developer Experience:** Add deterministic machine-readable outputs (e.g. `--json`) and read-only MCP diagram inspection tools.
- **Upcoming `v0.8.0` Motion Engine Presets:** Once the preset API lands, contribute self-contained zero-JS motion presets with golden SVG snapshots.
- **Real-World Showcase:** Use `wirepulse` in your own repository README and add it to `SHOWCASE.md`.

## Guidelines

1. Keep **zero runtime dependencies** in `package.json`.
2. Ensure every generated SVG passes `validateSvg()` (`githubSafe === true`, zero `<script>`, zero external URLs).
3. Add regression tests in a dedicated `test/<topic>.test.ts` file (picked up automatically by `npm test`) to avoid merge conflicts in `test/wirepulse.test.ts`.
4. Confirm `npm run lint && npm test` passes before opening a PR (and `npm run contrib:check` when touching themes or templates).
