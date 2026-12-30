# Changelog

All notable changes to `wirepulse` will be documented in this file.

## [Unreleased]

### Added
- **Motion Engine (`src/motion/`):** `motion: parallel|cascade` and a global `flow: packet|pulse|comet|dash|solid` animate edges with CSS only, on one shared loop. Cascades follow data-flow order through fan-outs, joins, cycles and `<->` edges, at a pace the eye can follow (1.2 s per stage at normal speed). A single `flow=comet` edge also turns the engine on. Diagrams that use none of these compile to the same bytes as before.
- **Motion Limits:** Large diagrams use simpler comets (over 64 comet edges), merged stages (over 32) or a static SVG (over 128 animated edges or 32 KiB of motion CSS). The CLI, `compileDiagram().warnings` and Studio report it.
- **Studio MOTION Panel (`src/studio-html.ts`):** Flow, sequence and speed controls that stay in sync with the source, a reduced-motion preview and live stage and loop figures. Studio opens with the new `ai-agent-cascade` template, a 9-node, 5-stage AI agent architecture.
- **Studio Share Link (`src/studio-html.ts`):** Downloading the SVG or copying a README snippet shows a one-line link to the `#wirepulse` Discord channel in the existing notification. No popup, and nothing is sent.

### Changed
- **Studio Redesign (`src/studio-html.ts`):** Refreshed visual identity, a toolbar that wraps into input, appearance and export groups, and a compact mobile layout.

### Fixed
- **Studio Interactions (`src/studio-html.ts`):** The Copy README menu is no longer clipped, zoomed diagrams stay fully scrollable, node dragging is accurate at any zoom and works on touch screens, clipboard failures are reported, paused SVG downloads warn, and the WebM export releases its object URL.
- **MCP Theme Argument (`src/mcp.ts`, #81):** `compile_diagram` matches theme names case-insensitively and returns an error that lists the valid themes when `theme` is unknown or not a string, instead of rendering with another theme.

### Accessibility
- **Studio (`src/studio-html.ts`):** Native modal dialogs, labelled fields, `aria-pressed` / `aria-expanded` state, Escape for the icon panel, visible focus, and reduced-motion support. Exported SVGs are unchanged.

## [0.7.0] - 2026-12-25

### Added
- **Docker Compose `depends_on` Condition Labels (`src/compose.ts`, #33 by `@ysfce`):** Maps `service_healthy` to `healthy` and `service_completed_successfully` to `completed successfully` edge labels across block and inline syntax, removing warnings for mapped conditions while preserving line-numbered `--strict` warnings for unsupported ones.

### Performance
- **Multi-Pass Barycenter Crossing Reduction (`src/layout.ts`, #34 by `@Mouradd74`):** Alternates forward and backward barycenter sweeps (up to 8 passes with early exit) while preserving group-slot contiguity to reduce edge crossings deterministically in both `LR` and `TB` layouts.

### Security
- **Local Studio CSRF & DNS-Rebinding Protection (`src/studio.ts`, `src/studio-html.ts`):** Validates `Host` allowlist on all requests, enforces same-origin `Origin`, `application/json`, `Cache-Control: no-store`, and a per-session random `X-Wirepulse-Token` verified with `crypto.timingSafeEqual`.

### Documentation
- **README & Hero Diagrams (`README.md`, `examples/hero.wp`):** Refreshed above-the-fold with compiled dark/light event-driven hero SVGs, live Shields badges (`npm`, monthly downloads, contributors, `help wanted`, CI), a top-level Contributing guide, and collapsible `<details>` reference sections.

## [0.6.1] - 2026-12-25

### Fixed
- **Monorepo UI Library Classification (`src/repo-analyzer.ts`):** Workspace packages under `packages/*` or `libs/*` that list React, Vue, or Svelte only in `peerDependencies` / `devDependencies` (not runtime `dependencies`) are now labeled `UI Library` with the `layers` icon instead of `React SPA` / `Vue App`.

### Changed
- **Docs:** Added brief CLI examples for `wirepulse repo --no-workspaces` and `wirepulse import --strict` in `README.md`.
- **Automated OIDC Releases:** Added `.github/workflows/release.yml` for zero-secret publishing to npm (Trusted Publishing with `--provenance`) and the Official MCP Registry (`github-oidc`).

## [0.6.0] - 2026-12-25

### Added
- **Adaptive Node Sizing & 2-Line Label Wrapping (`src/text-metrics.ts`):** Dependency-free Unicode-aware width estimation grows node cards from `204px` up to `280px` and wraps long labels across two lines at spaces, `-`, `_`, `/`, `.`, and `:`. Short labels preserve exact `204 × 76` geometry, XML escaping runs strictly after wrapping, and `<svg>` publishes `data-wp-step-x` / `data-wp-step-y` so Studio drag-to-move stays aligned.
- **Line-Numbered Import Warnings & `--strict` (`src/mermaid.ts`, `src/compose.ts`, `src/cli.ts`, Studio):** Added `convertMermaidWithWarnings()` and `convertComposeWithWarnings()` without breaking existing signatures. CLI `import` prints line-numbered warnings to `stderr`, `--strict` exits `1` without overwriting the output `.wp` file, and Studio renders diagnostics safely via `textContent`.
- **Monorepo Workspace Detection (`src/workspaces.ts`, `src/repo-local.ts`, `src/repo-analyzer.ts`):** Detects `pnpm-workspace.yaml`, npm/Yarn `workspaces`, and `apps/*` + `packages/*` conventions (2+ packages). Renders grouped package dependency graphs with `stack-card` support, caps remote reads via `raw.githubusercontent.com` (`api.github.com` stays at 2 calls), and adds `--no-workspaces` to fall back to a single-package diagram.

### Fixed & Hardened
- Passed `--no-workspaces` cleanly to local `buildLocalSnapshot()` and added `realpathSync()` symlink containment checks inside repository roots.
- Checked root manifests against the full GitHub tree rather than the 600-entry slice in large repositories.
- Reported warnings for inline Docker Compose `depends_on` mappings (e.g., `db: { condition: service_healthy }`).
- Refactored `truncateToWidth()` to a single-pass `O(n)` calculation.
- Updated `README.md` above-the-fold layout for instant clarity.

## [0.5.2] - 2026-12-23

### Added
- **MCP `get_template` Tool** (PR #22 by `@shiwng`): Fetches the full `.wp` source for any built-in template ID using `getTemplateById`, returning `isError: true` with available IDs when not found.
- **Studio Keyboard Shortcuts** (PR #23 by `@shiwng`): `Esc` closes modals/copy menu, and `Cmd/Ctrl+Enter` forces an immediate re-render from the editor.
- **Extended Docker Compose Port Parsing** (PR #24 by `@briandicky09`): Supports IPv4/IPv6 host-IP short bindings (`127.0.0.1:8080:80`, `[::1]:9090:90`), protocol suffixes (`8443:443/tcp`), multi-line long-syntax port objects (`target`, `published`, `protocol`, `host_ip`), and inline flow mappings (`{ target: 5432, published: "5432" }`), plus `extractHostPort()` for accurate node badges.

### Changed
- **CI & Docs:** Dropped capacity-blocked `macos-latest` runner in favor of reliable Ubuntu (Node 20/22/24) + Windows (Node 22) matrix with `concurrency`, added Glama score badge to `README.md`, and added `.github/PULL_REQUEST_TEMPLATE.md`.

## [0.5.1] - 2026-12-22

### Added
- **Official MCP Registry Metadata:** Added `mcpName` (`io.github.Rynia/wirepulse`) to `package.json` and a `server.json` manifest targeting `npx wirepulse@0.5.1 mcp` so `wirepulse` can be listed in the Official MCP Registry.

### Fixed
- **MCP `compile_diagram` Error Guard:** Returns `isError: true` with line-numbered parse errors and skips writing `outPath` when input fails to parse.
- **Docker Compose Importer Reliability:** Properly ignores nested keys (`condition`, `restart`) in long-form `depends_on` blocks and no longer fabricates sequential edges when services omit `depends_on`.
- **CI Alignment:** CI workflow now runs `npm run contrib:check` directly to match local contributor verification.

## [0.5.0] - 2026-12-22

### Added
- **Docker Compose Importer (`wirepulse import compose.yaml`):** Zero-dependency YAML importer converting `services`, `image`, `depends_on`, and `ports` into clean `.wp` diagrams and CSP-safe animated SVGs.
- **Profile / README Stack Card Preset (`wirepulse repo . --preset stack-card`):** Generates a compact, single-group animated tech stack card ready for GitHub profile READMEs.
- **Safe `?svg=` Studio Loader & Clickable Edit Links:** Load embedded `.wp` source directly from allowlisted GitHub raw URLs (`raw.githubusercontent.com` / `gist.githubusercontent.com`) without ever injecting raw SVG into the DOM. Copy README snippets now include a clickable `[Edit this diagram in wirepulse]` link.
- **Contributor Engine (`npm run contrib:check` & Lane Issue Templates):** One-command verification of zero runtime dependencies, build/tests, and CSP safety across every template × theme pair, plus structured `lane:icon`, `lane:theme`, and `lane:importer` GitHub issue templates.
- **Community Contributions Merged:**
  - **Gruvbox Dark & Solarized Light themes** (PR #15 by `@Pybsama`)
  - **FastAPI stack template** (PR #16 by `@shiwng`)
  - **Dracula & Tokyo Night themes** (PR #17 by `@shiwng`)

## [0.4.0] - 2026-12-11

### Added
- **Zero-Dependency Built-in MCP Server (`npx wirepulse mcp`):** Pure JSON-RPC 2.0 over `stdio` so AI coding agents (Claude Code, Cursor, Antigravity, Windsurf, Codex) can directly call `compile_diagram`, `extract_source`, `list_themes`, and `list_templates` to generate and maintain animated architecture SVGs in `README.md`.
- **Self-Contained Editable SVGs — Zero Diagram Rot (`wirepulse extract <svg>`):** Every compiled SVG now embeds its original `.wp` source inside a GitHub-CSP-safe XML comment (`<!-- wirepulse:source:base64 ... -->`). Run `npx wirepulse extract diagram.svg -o diagram.wp` to recover the editable source from any exported SVG.

## [0.3.1] - 2026-12-06

### Added
- **Reusable GitHub Action (`action.yml`):** Ready for GitHub Marketplace — auto-compile `.wp`, `.mmd` (Mermaid), or local repository architectures into CSP-validated animated SVGs in CI.
- **Catppuccin Mocha & Nord Themes** (contributed by `@jamesyshd19-cmyk` in PR #5!).

## [0.3.0] - 2026-12-04

### Added
- **Auto-Generate Architecture from Any GitHub Repo or Local Folder (`⚡ From GitHub Repo` & `wirepulse repo`):** Analyzes file structure and manifests (`package.json`, `requirements.txt`, `pyproject.toml`, `go.mod`, `Cargo.toml`, `docker-compose.yml`, `Dockerfile`, `.github/workflows`) to automatically generate an editable animated `wirepulse` architecture SVG in seconds — works 100% client-side in the GitHub Pages Web Studio and locally via `npx wirepulse repo .`.

## [0.2.0] - 2026-12-04

### Added
- **Mermaid Flowchart Importer:** Convert existing Mermaid `flowchart`/`graph` diagrams into animated `wirepulse` `.wp` DSL or directly into animated SVGs (`wirepulse import <file.mmd>`, `wirepulse build <file.mmd>`, plus **"✨ Import Mermaid"** modal in Visual Studio) with automatic semantic icon and accent color inference.
- **Standalone Zero-Backend Web Studio for GitHub Pages (`docs/index.html`):** Full client-side studio compiled to native ES modules (`npm run build:pages`) with automated GitHub Pages deployment workflow (`.github/workflows/pages.yml`).
- Browser-compatible `TextEncoder` byte sizing in `validateSvg` so the entire core compiler runs identically in browsers and Node.js.

## [0.1.0] - 2026-12-04

### Added
- Human-friendly `.wp` Diagram-as-Code DSL parser and JSON spec parser with line-numbered diagnostics.
- Hybrid automatic topological layered layout engine (cycle-safe, barycenter crossing reduction) with explicit `col`/`row` overrides and group/cluster bounding boxes.
- Pure zero-JS animated SVG compiler supporting flowing packets (`<animateMotion>`), animated dashes, pulse waves, bidirectional traffic, glowing active node LEDs, floating metric badges, 30 inline vector icons, 6 themes (`auto`, `midnight`, `linear`, `blueprint`, `terminal`, `paper`), automatic GitHub Dark/Light mode (`prefers-color-scheme`), and `prefers-reduced-motion` support.
- Local-first interactive **Visual Studio** (`npx wirepulse studio`) with live editor, drag-and-drop grid snapping, GitHub Light/Dark preview switcher, 6 real-world templates, shareable hash URLs, and 1-click SVG, 2x PNG, and animated WebM export.
- GitHub README / Camo CSP validator (`wirepulse validate`) and CLI workflow (`init`, `build`, `build --light-dark`, `watch`, `studio`, `templates`).
- Zero runtime dependencies and full TypeScript programmatic SDK.
