# Contributing to `wirepulse`

Thank you for helping make **`wirepulse`** the best open-source animated architecture diagram tool for GitHub READMEs!

## Need a Hand?

Discuss implementation ideas, ask questions, and meet other contributors on [Discord](https://ryniastudios.com.tr/discord/contribute) (completely optional).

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

- **Mermaid (`flowchart LR/TD`) Importer:** Convert existing Mermaid diagrams directly into `.wp` syntax so teams can upgrade static README diagrams in seconds.
- **More Inline Vector Icons:** Add clean 24x24 stroke icons in `src/icons.ts` (Kubernetes, Docker, Kafka, GraphQL, S3, Webhook, Metrics, etc.).
- **New Curated Themes:** Add designer palettes in `src/themes.ts` (Catppuccin, Dracula, Solarized, Nord, Gruvbox).
- **Sequence Diagram Mode:** Support vertical lifeline sequence animations alongside architecture graphs.
- **GitHub Action:** Official `wirepulse-action` to auto-rebuild `.wp` files into `.svg` on pull requests.

## Guidelines

1. Keep **zero runtime dependencies** in `package.json`.
2. Ensure every generated SVG passes `validateSvg()` (`githubSafe === true`, zero `<script>`, zero external URLs).
3. Add unit tests in `test/wirepulse.test.ts` for new features or bug fixes.
4. Confirm `npm run lint`, `npm run build`, and `npm run test:unit` all pass before opening a PR.
