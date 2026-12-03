# Changelog

All notable changes to `wirepulse` will be documented in this file.

## [0.1.0] - 2026-12-04

### Added
- Human-friendly `.wp` Diagram-as-Code DSL parser and JSON spec parser with line-numbered diagnostics.
- Hybrid automatic topological layered layout engine (cycle-safe, barycenter crossing reduction) with explicit `col`/`row` overrides and group/cluster bounding boxes.
- Pure zero-JS animated SVG compiler supporting flowing packets (`<animateMotion>`), animated dashes, pulse waves, bidirectional traffic, glowing active node LEDs, floating metric badges, 30 inline vector icons, 6 themes (`auto`, `midnight`, `linear`, `blueprint`, `terminal`, `paper`), automatic GitHub Dark/Light mode (`prefers-color-scheme`), and `prefers-reduced-motion` support.
- Local-first interactive **Visual Studio** (`npx wirepulse studio`) with live editor, drag-and-drop grid snapping, GitHub Light/Dark preview switcher, 6 real-world templates, shareable hash URLs, and 1-click SVG, 2x PNG, and animated WebM export.
- GitHub README / Camo CSP validator (`wirepulse validate`) and CLI workflow (`init`, `build`, `build --light-dark`, `watch`, `studio`, `templates`).
- Zero runtime dependencies and full TypeScript programmatic SDK.
