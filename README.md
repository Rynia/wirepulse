# wirepulse

Compile architecture diagrams into animated SVGs that work directly in GitHub READMEs. No JavaScript required in the output.

[![npm version](https://img.shields.io/npm/v/wirepulse?style=flat-square&labelColor=161c17&color=bef264)](https://www.npmjs.com/package/wirepulse)
[![npm downloads per month](https://img.shields.io/npm/dm/wirepulse?style=flat-square&labelColor=161c17&color=bef264)](https://www.npmjs.com/package/wirepulse)
[![Contributors](https://img.shields.io/github/contributors/Rynia/wirepulse?style=flat-square&labelColor=161c17&color=bef264)](https://github.com/Rynia/wirepulse/graphs/contributors)
[![Help wanted issues](https://img.shields.io/github/issues/Rynia/wirepulse/help%20wanted?style=flat-square&labelColor=161c17&color=bef264)](https://github.com/Rynia/wirepulse/issues?q=is%3Aissue+is%3Aopen+label%3A%22help+wanted%22)
[![CI](https://img.shields.io/github/actions/workflow/status/Rynia/wirepulse/ci.yml?branch=main&label=CI&style=flat-square&labelColor=161c17)](https://github.com/Rynia/wirepulse/actions/workflows/ci.yml)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./examples/hero-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="./examples/hero-light.svg" />
  <img alt="Event-driven architecture: a client calls an API gateway and a service, which writes to a database and publishes to a queue consumed by a worker" src="./examples/hero-dark.svg" width="100%" />
</picture>

*Generated with wirepulse. The animation runs inside the SVG.* · [View diagram source](./examples/hero.wp)

[Built a diagram? Share it in #wirepulse and get feedback on your architecture ↗](https://ryniastudios.com.tr/discord/github)

```bash
npx wirepulse repo . -o architecture.svg
npx wirepulse studio
```

**[Open Live Studio ↗](https://rynia.github.io/wirepulse/)** · [Quick start](#quick-start) · [Contribute](https://github.com/Rynia/wirepulse/contribute) · [Discord](https://ryniastudios.com.tr/discord/github)

Pure TypeScript. Zero runtime dependencies.

## Quick start

Requires Node.js 20 or newer.

```bash
# Scaffold a diagram, then compile it
npx wirepulse init architecture.wp --template microservices-kafka
npx wirepulse build architecture.wp -o docs/architecture.svg

# Or generate one from a public GitHub repository
npx wirepulse repo Rynia/wirepulse -o docs/architecture.svg

# Check that the output is safe for a GitHub README
npx wirepulse validate docs/architecture.svg
```

Or paste into your AI coding agent (Claude Code, Codex, Antigravity, Cursor):

```text
Generate an animated architecture diagram for this repository with `npx wirepulse repo . -o docs/architecture.svg`, validate it with `npx wirepulse validate docs/architecture.svg`, and embed it in README.md.
```

Share your diagrams, get feedback, or help shape v0.8.0 on [Discord](https://ryniastudios.com.tr/discord/github).

## Contributing

> [!TIP]
> New here? [Find a first issue →](https://github.com/Rynia/wirepulse/contribute) or [Browse help wanted](https://github.com/Rynia/wirepulse/issues?q=is%3Aissue+is%3Aopen+label%3A%22help+wanted%22).

Compiler, layout, parser, MCP server, and importer issues are great places to start. You can also add your repository to [SHOWCASE.md](SHOWCASE.md). See [CONTRIBUTING.md](CONTRIBUTING.md) for setup.

```bash
git clone https://github.com/Rynia/wirepulse.git
cd wirepulse && npm install && npm test
```

## Input formats

| Input | What you get | Command |
| --- | --- | --- |
| wirepulse DSL (`.wp`, `.json`) | Full control of nodes, groups, edges and animation | `npx wirepulse build architecture.wp` |
| Mermaid `flowchart` (`.mmd`) | Converted nodes and edges with inferred icons | `npx wirepulse build architecture.mmd` |
| Docker Compose (`.yml`, `.yaml`) | Edges from `depends_on`; health and completion conditions become edge labels | `npx wirepulse import compose.yaml -o stack.wp` |
| Repository or monorepo workspaces | Detected stack, or a package dependency graph | `npx wirepulse repo . -o architecture.svg` |

![AI Coding Agent & MCP Runtime — generated with wirepulse](./examples/ai-agent-mcp.svg)

## Reference

<details>
<summary><strong>CLI commands and options</strong></summary>

### 1. Scaffold a Starter Diagram
```bash
npx wirepulse init architecture.wp --template microservices-kafka
npx wirepulse init backend.wp --template fastapi
```

### 2. Compile to a GitHub-Safe Animated SVG
```bash
npx wirepulse build architecture.wp -o docs/architecture.svg
```

### 3. Or Emit Explicit Light + Dark SVGs with `<picture>` Snippet
```bash
npx wirepulse build architecture.wp -o docs/architecture.svg --light-dark
```

### 4. Validate Any SVG for GitHub README / Camo Safety
```bash
npx wirepulse validate docs/architecture.svg
npx wirepulse check architecture.wp docs/architecture.svg
```

For a self-contained SVG, `wirepulse check diagram.svg` compares against its embedded source. Pass the same rendering options used for the build. Use `--theme paper` and `--theme midnight` to check the light and dark outputs separately.

### 5. Watch Mode (Rebuild on Every Save)
```bash
npx wirepulse watch architecture.wp -o docs/architecture.svg
```

### Repository analysis

```bash
# Scan your current local project -> instant animated README SVG
npx wirepulse repo . -o docs/architecture.svg

# Or analyze any public GitHub repo
npx wirepulse repo Rynia/wirepulse -o docs/architecture.svg
```

`wirepulse` automatically detects frontend frameworks, API servers, AI/LLM SDKs, databases (PostgreSQL, Supabase, SQLite, MongoDB), Redis, Kafka/queues, Docker, and CI pipelines — wiring them into a clean, editable animated SVG!

For a compact GitHub profile/README tech stack card, use the `stack-card` preset:

```bash
npx wirepulse repo . -o docs/stack.svg --preset stack-card
# Skip monorepo workspace detection and render a single-package diagram:
npx wirepulse repo . -o docs/architecture.svg --no-workspaces
```

The Live Studio does the same for a public repository URL (`From GitHub Repo`).

### Bento profile cards

Generate a small set of self-contained profile cards from a local JSON snapshot. No GitHub token, remote service, or runtime dependencies are needed. For example, save this as `profile.json`:

```json
{
  "name": "Example Developer",
  "headline": "Building small tools for the web",
  "bio": "I like readable code, diagrams, and open-source projects.",
  "stats": [
    { "label": "Projects", "value": 4 },
    { "label": "Languages", "value": "3" }
  ],
  "stack": ["TypeScript", "Node.js", "PostgreSQL", "Docker"],
  "projects": [
    { "name": "Demo toolkit", "description": "A tiny command-line toolkit." },
    { "name": "Example API", "description": "A self-contained sample API." }
  ]
}
```

Run this from the directory containing your README:

```bash
npx wirepulse profile profile.json -o assets/profile > profile-snippet.md
```

The command writes eight SVGs: `hero-light.svg` / `hero-dark.svg`, `stats-*`, `stack-*`, and `projects-*`. Copy the generated picture markup from `profile-snippet.md` into your README and commit the SVGs alongside it. The two narrow cards sit side by side when space allows and wrap when it does not; GitHub README images scale to the available width. The light and dark sources use wirepulse's existing Paper and Midnight palettes, with a light fallback. Regenerate after changing the JSON; no live metrics are fetched. Only include information you want published.

Only `name` is required. `headline` and `bio` are optional; `stats` accepts up to four label/value pairs (string or finite numeric values), `stack` up to eight technology names, and `projects` up to three name/description pairs. Omitted arrays produce empty cards. Long display text wraps or is abbreviated, with full text retained in the accessible descriptions and image alt text. Invalid field types or excessive entries fail before any SVG is written. The default output directory is `profile/`; use the same command to regenerate existing card files.

### Options

```text
-o, --out <path>     Output SVG path (default: <input>.svg); profile output directory (default: profile)
-t, --theme <name>   Override theme
--light-dark         Emit -light.svg and -dark.svg and print a <picture> snippet
--speed <num>        Animation speed multiplier
--no-grid            Hide background dot grid
--no-watermark       Hide corner watermark
-p, --port <num>     Studio HTTP port (default: 4173)
-f, --file <path>    Attach a .wp file to Studio for Ctrl+S saving
--no-open            Do not open the browser when starting Studio
--preset <name>      Repo output preset: architecture | stack-card
--no-workspaces      repo: skip monorepo detection
--strict             import: exit 1 without writing if anything would be lost
--template <id>      Template id for init
```

Run `npx wirepulse --help` for all commands.

</details>

<details>
<summary><strong>DSL syntax and diagram configuration</strong></summary>

```yaml
title: AI Coding Agent & MCP Runtime
subtitle: Pure zero-JS animated SVG — auto-adapts to GitHub Light & Dark mode
theme: auto          # auto | midnight | linear | blueprint | terminal | paper | catppuccin | nord | gruvbox | solarized | dracula | tokyo-night
direction: LR        # LR | TB
speed: normal        # slow | normal | fast

group client "Developer" color=cyan
group runtime "Agent Harness" color=violet
group tools "MCP Servers" color=emerald

node ide "IDE / Terminal" sub="Claude Code · Cursor" icon=terminal color=cyan group=client pulse=true
node agent "Agent Loop" sub="200k Context" icon=sparkles color=violet badge="LLM" group=runtime pulse=true
node router "MCP Router" sub="JSON-RPC 2.0" icon=cpu color=blue group=runtime
node repo "Codebase" sub="AST + Git Diffs" icon=git color=emerald group=tools
node vec "Vector Index" sub="pgvector" icon=database color=amber group=tools
node web "Web Grounding" sub="Live Docs" icon=globe color=rose group=tools

ide -> agent "prompt" flow=packet color=cyan speed=fast
agent <-> router "tools/call" flow=packet color=violet packets=2
router <-> repo "read / edit" flow=dash color=emerald
router -> vec "semantic search" flow=packet color=amber
router -> web "fetch url" flow=pulse color=rose
```

Built-in community palettes include [Catppuccin Mocha](https://catppuccin.com/palette/#mocha) (`catppuccin`), [Nord](https://www.nordtheme.com/docs/colors-and-palettes/) (`nord`), [Gruvbox Dark](https://github.com/morhetz/gruvbox#palette) (`gruvbox`), [Solarized Light](https://ethanschoonover.com/solarized/) (`solarized`), [Dracula](https://draculatheme.com/contribute) (`dracula`), and [Tokyo Night](https://github.com/folke/tokyonight.nvim) (`tokyo-night`).

### Layout, Styling & Animation Reference

- **Automatic Layered Layout:** Omit coordinates and `wirepulse` computes a clean topological layout with barycenter crossing minimization. Override any node with `col=1 row=2` (or drag it in Studio!).
- **Sequence Layout:** Set `mode: sequence` to lay out actors from left to right in node declaration order and messages from top to bottom in edge declaration order. Lifelines and horizontal arrows show request/response flows, including self-messages. See the example below.
- **Flow Types:** `flow=packet` (glowing moving data packets), `flow=dash` (flowing dashed wire), `flow=pulse` (traveling light wave), `flow=comet` (bright head with a fading trail), `flow=solid` (clean static wire).
- **Motion Engine:** Add `motion: cascade` to play edges stage by stage in data-flow order, or `motion: parallel` to play them all at once. A global `flow: packet|pulse|comet|dash|solid` sets the default for every edge and `speed: slow|normal|fast` the pace (1.8, 1.2 or 0.72 s per cascade stage); an edge's own `flow=` and `speed=` always win. A single `flow=comet` edge also turns the engine on for its diagram. Edges on a cycle share one stage, and sequence diagrams follow message order. Diagrams that use none of these render exactly as before. Above 64 comet edges, comets get simpler; above 128 animated edges or 32 KiB of motion CSS, the SVG is static. The example below is [`ai-agent-cascade.wp`](examples/ai-agent-cascade.wp).

  ![AI Agent Cascade](./examples/ai-agent-cascade.svg)

  Describe your architecture in plain text, compile it once, and the SVG animates in your GitHub README with no JavaScript, video or external requests.

  <details>
  <summary><strong>View the 28 lines of plain text that generated this SVG</strong></summary>

  ```yaml
  title: AI Agent Request Cascade
  subtitle: Plain text in, animated SVG out. No JavaScript, plays right in your README.
  theme: auto
  direction: LR
  motion: cascade
  flow: comet
  speed: normal

  group runtime "Agent Runtime" color=violet
  group context "Context & Tools" color=emerald

  node user "User" sub="Chat / IDE" icon=user color=cyan col=0 row=0 x=70 y=142 pulse=true
  node api "API Gateway" sub="Auth · Rate Limit" icon=shield color=blue col=0 row=1 x=70 y=302
  node planner "Agent Planner" sub="LLM · Orchestrator" icon=sparkles color=violet badge="LLM" group=runtime col=1 row=1 x=390 y=302 pulse=true
  node memory "Vector Memory" sub="Embeddings" icon=database color=amber group=context col=2 row=0 x=730 y=142
  node tools "MCP Tools" sub="JSON-RPC 2.0" icon=plug color=emerald group=context col=2 row=1 x=730 y=302
  node sandbox "Code Sandbox" sub="Isolated Exec" icon=terminal color=orange group=context col=2 row=2 x=730 y=462
  node guard "Response Guard" sub="Citations · Policy" icon=lock color=rose col=3 row=1 x=1070 y=302
  node trace "Trace & Evals" sub="OpenTelemetry" icon=chart color=blue col=3 row=0 x=1070 y=142
  node answer "Streamed Answer" sub="Grounded Output" icon=check color=cyan col=3 row=2 x=1070 y=462

  user -> api "prompt" color=cyan
  api -> planner "route" color=blue
  planner -> memory "recall" color=amber
  planner -> tools "call" color=emerald
  planner -> sandbox "run" color=orange
  memory -> guard "context" color=amber
  tools -> guard "results" color=emerald
  sandbox -> guard "output" color=orange
  guard -> trace "spans" color=blue
  guard -> answer "stream" color=rose
  ```

  </details>

- **Bidirectional Wires:** Use `<->` (or `bidir=true`) for two-way arrowheads and reverse-direction return packets.
- **Themes:** `auto` (adapts seamlessly to GitHub Light & Dark via `@media (prefers-color-scheme: dark)`), `midnight`, `linear`, `blueprint`, `terminal`, `paper`, `catppuccin`, `nord`, `gruvbox`, `solarized`, `dracula`, `tokyo-night`.
- **Accents:** `cyan`, `violet`, `emerald`, `amber`, `rose`, `blue`, `orange`, `slate`.
- **Built-In Inline Vector Icons:** `browser`, `terminal`, `server`, `database`, `bolt`, `cache`, `queue`, `shield`, `sparkles`, `ai`, `cpu`, `git`, `globe`, `cloud`, `box`, `user`, `mobile`, `code`, `lock`, `plug`, `layers`, `storage`, `chart`, `mail`, `clock`, `key`, `search`, `check`, `api`, `lambda`.

### Sequence diagrams

```yaml
title: Order request
mode: sequence
theme: auto

node client "Client" icon=browser color=cyan
node api "Orders API" icon=server color=violet
node db "Orders DB" icon=database color=emerald

client -> api "POST /orders" flow=packet
api -> api "validate input" flow=solid
api -> db "INSERT order" flow=packet
db -> api "order ID" flow=dash
api -> client "201 Created" flow=dash
```

Compile the runnable [sequence example](examples/sequence.wp) with `npx wirepulse build examples/sequence.wp --light-dark`, or paste it into Studio. Declare actors with `node`; actors introduced only by edges are placed after explicitly declared actors. Each edge is a distinct message row, so write a response as its own edge in the opposite direction. `<->` keeps both arrowheads on a single row. Theme, animation, icons, labels, and node styling work as usual. Sequence diagrams use horizontal actor order rather than `direction`, `col`/`row`, `x`/`y`, group boxes, or edge `curve` overrides. Reorder node declarations instead of dragging them in Studio. JSON diagrams can use the same mode with `"mode": "sequence"`. Omit `mode` (or use `mode: architecture`) for the existing architecture layout.

</details>

<details>
<summary><strong>Importing Mermaid diagrams</strong></summary>

```bash
npx wirepulse import architecture.mmd -o architecture.wp
# Or compile a Mermaid file straight into an animated SVG
npx wirepulse build architecture.mmd -o docs/architecture.svg
# Fail with exit code 1 (without writing .wp) if any construct would be lost
npx wirepulse import architecture.mmd -o architecture.wp --strict
```

`wirepulse` automatically recognizes databases, caches, queues, API gateways, AI agents, browsers, and clusters — assigning crisp inline vector icons, semantic colors, and animated packet flows out of the box.

</details>

<details>
<summary><strong>Docker Compose and <code>depends_on</code> relationships</strong></summary>

```bash
npx wirepulse import compose.yaml -o stack.wp
npx wirepulse import compose.yaml -o stack.wp --strict
```

Compose imports show named-volume counts and explicit network names on service badges alongside the published port. Only declared `depends_on` relationships create edges. The conditions `service_healthy` and `service_completed_successfully` become the edge labels `healthy` and `completed successfully`. Dependencies with `required: false` are drawn as dashed edges labeled `optional`, or `healthy (optional)` and `completed successfully (optional)` when combined with those conditions.

</details>

<details>
<summary><strong>Monorepo workspace discovery</strong></summary>

`wirepulse repo` reads `pnpm-workspace.yaml`, npm/Yarn `workspaces`, and the `apps/*` + `packages/*` convention. With two or more packages it draws a grouped package dependency graph; the `stack-card` preset is supported. Pass `--no-workspaces` to draw a single-package diagram instead.

```bash
npx wirepulse repo . -o docs/architecture.svg
npx wirepulse repo . -o docs/architecture.svg --no-workspaces
```

</details>

<details>
<summary><strong>MCP server and editor integration</strong></summary>

[![Glama MCP Server](https://glama.ai/mcp/servers/Rynia/wirepulse/badges/score.svg)](https://glama.ai/mcp/servers/Rynia/wirepulse)

`wirepulse` ships with a **zero-dependency stdio MCP server** (`npx -y wirepulse mcp`):

### Claude Code
```bash
claude mcp add wirepulse -- npx -y wirepulse mcp
```

### Cursor / Windsurf / Antigravity (`mcp.json`)
```json
{
  "mcpServers": {
    "wirepulse": {
      "command": "npx",
      "args": ["-y", "wirepulse", "mcp"]
    }
  }
}
```

### Recommended `AGENTS.md` snippet
```md
When asked to document or diagram this repository's architecture:
1. Use the `wirepulse` MCP tools to compile a `.wp` source into a GitHub-CSP-safe SVG.
2. Validate the generated SVG (`githubSafe: true`) and commit it to `docs/architecture.svg`.
3. Keep the embedded `.wp` source intact so future updates can run `npx wirepulse extract`.
```

### AI coding agent skill

`wirepulse` ships with an official [`SKILL.md`](SKILL.md) so AI coding agents can automatically generate, update, and CSP-validate animated architecture diagrams for any repository:

```bash
# One-command repo-to-animated-SVG via CLI
npx wirepulse repo . -o docs/architecture.svg --theme auto
```

Point your agent (Claude Code, Cursor, Codex, Antigravity, or Copilot) to [`SKILL.md`](SKILL.md) and ask: *"Generate an animated wirepulse architecture diagram for this repo and embed it in README.md."*

</details>

<details>
<summary><strong>Graph layout and crossing reduction</strong></summary>

Omit coordinates and `wirepulse` computes a layered topological layout. Alternating barycenter sweeps reorder nodes within layers to reduce edge crossings, and the existing order is kept on ties. Explicit `col` / `row` / `x` / `y` values are respected.

</details>

<details>
<summary><strong>SVG security, Studio CSRF protection, and release provenance</strong></summary>

### GitHub README CSP safety

Every SVG compiled by `wirepulse` is verified against strict rules:
- **Zero `<script>` tags** and **zero `on*=` event handlers**
- **Zero external URLs** (all icons and CSS styles are strictly inline)
- **Frame-0 & `prefers-reduced-motion` safe** (every node, wire, arrow, and label is fully drawn at `t = 0` so static previews, PDFs, and reduced-motion browsers look razor sharp)

### Local Studio request checks

The local Studio binds to `127.0.0.1` by default and refuses requests with an unrecognized `Host` header (DNS rebinding). `POST /api/*` requests must also pass an `Origin` check, send `Content-Type: application/json`, and carry a per-session token.

### Release provenance

Releases are published to npm through OIDC Trusted Publishing with `--provenance`, and to the MCP Registry through GitHub OIDC, without stored publish tokens. See [release.yml](.github/workflows/release.yml).

</details>

<details>
<summary><strong>Why wirepulse</strong></summary>

Static Mermaid/Excalidraw boxes work fine, until you want your README or docs to actually **show data moving through your architecture** like Stripe, Linear, or Vercel docs.

Existing animated diagram tools rely on **JavaScript (GSAP / React)** — which GitHub's Camo proxy strips and blocks inside `README.md`.

**`wirepulse`** compiles a clean Diagram-as-Code DSL (`.wp` or `.json`) — or edits from its built-in drag-and-drop **Visual Studio** — into **100% self-contained, zero-JS animated SVGs**:

| Feature | `wirepulse` | Mermaid / D2 | GSAP / HTML Diagram Tools |
| --- | :---: | :---: | :---: |
| **Live Animated Data Packets & Flows** | ✅ | ❌ | ✅ |
| **Works Natively Inside GitHub `README.md` (Zero JS)** | ✅ | ✅ | ❌ *(blocked by CSP)* |
| **Auto GitHub Light & Dark Mode (`prefers-color-scheme`)** | ✅ | ⚠️ | ❌ |
| **1-Click Mermaid Flowchart Import & Auto-Icons** | ✅ | — | ❌ |
| **Built-In Drag-and-Drop Visual Studio (Web + Local)** | ✅ | ❌ | ⚠️ |
| **1-Click Export to SVG, 2x PNG & Animated WebM** | ✅ | ❌ | ❌ |
| **Zero Runtime Dependencies** | ✅ | ❌ | ❌ |

</details>

<details>
<summary><strong>Visual Studio</strong></summary>

Try it immediately in your browser at **[rynia.github.io/wirepulse](https://rynia.github.io/wirepulse/)** — or launch it locally with live disk saving (`Ctrl+S`):

```bash
npx wirepulse studio
```

![wirepulse Visual Studio](./docs/studio-preview.png)

- **Live Split-Pane Editor** with real-time syntax diagnostics and **built-in architecture templates**
- **Drag-and-Drop Node Repositioning** right on the SVG canvas (snaps cleanly to grid and updates your `.wp` code!)
- **GitHub Light / Dark Mode Live Preview** to inspect `theme: auto` before committing
- **1-Click Exports:** Pure Animated `.svg`, GitHub `<picture>` Light+Dark Markdown snippet, **2x Retina `.png`**, **Animated `.webm` video** (for X/Twitter, LinkedIn & slides), and **Shareable URLs**
- **Live Disk Sync:** Pass `--file architecture.wp` and hit `Ctrl+S` to save directly back to your repository!

</details>

<details>
<summary><strong>GitHub Action</strong></summary>

Use `Rynia/wirepulse` directly in your GitHub Actions workflow to keep animated README SVGs automatically up to date and CSP-validated on every push:

```yaml
- uses: Rynia/wirepulse@v0.6.1
  with:
    input: architecture.wp       # or architecture.mmd (Mermaid!)
    output: docs/architecture.svg
    theme: auto
```

Or auto-generate an animated architecture SVG straight from your repository structure:

```yaml
- uses: Rynia/wirepulse@v0.6.1
  with:
    mode: repo
    input: .
    output: docs/architecture.svg
```

</details>

<details>
<summary><strong>Programmatic TypeScript / Node.js API</strong></summary>

```ts
import { compileDiagram } from "wirepulse";

const { svg, errors, validation } = compileDiagram(`
title: Payment Flow
theme: auto
node web "Checkout" icon=browser color=cyan pulse=true
node api "Stripe API" icon=shield color=violet badge="TLS 1.3"
web -> api "charge" flow=packet color=cyan packets=2
`);

console.log(validation.githubSafe); // true
```

</details>

<details>
<summary><strong>Showcase</strong></summary>

All generated by `wirepulse`.

### Microservices + Kafka (`theme: midnight`)
![Microservices + Kafka](./examples/microservices-kafka.svg)

### Hybrid RAG & Vector Search (`theme: blueprint`)
![Hybrid RAG Retrieval Engine](./examples/rag-pipeline.svg)

See real GitHub READMEs using `wirepulse` in [SHOWCASE.md](SHOWCASE.md) — using `wirepulse` in your repo? Open a 1-minute PR to add your project!

</details>

## Support

If wirepulse is useful to you, a star or a share helps others find it.

---

Built by [Muharrem Özmen](https://github.com/Rynia) at [Rynia Studios](https://ryniastudios.com.tr).

[Live Studio](https://rynia.github.io/wirepulse/) · [npm](https://www.npmjs.com/package/wirepulse) · [Contributors](https://github.com/Rynia/wirepulse/graphs/contributors) · [MIT License](LICENSE)
