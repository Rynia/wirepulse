import { ICON_NAMES } from "./icons.js";
import { TEMPLATES } from "./templates.js";
import { THEME_NAMES } from "./themes.js";

export interface StudioHtmlOptions {
  initialSource: string;
  fileName?: string;
  canSaveToDisk: boolean;
  version: string;
  /** Per-session secret sent with every POST /api/* request (server mode only). */
  apiToken?: string;
  /** "server" calls /api/* on local Node server; "static" imports ./app/browser-core.js directly in browser (GitHub Pages). */
  mode?: "server" | "static";
  moduleImportPath?: string;
}

function safeJsonForScript(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c").replace(/>/g, "\\u003e");
}

const SAMPLE_MERMAID = `flowchart LR
  subgraph Client
    Web[Next.js Web App]
    Mob[Mobile App]
  end
  subgraph Backend
    GW[API Gateway]
    API[Order Service]
    Cache[(Redis Cache)]
    DB[(PostgreSQL)]
    Bus[Kafka Event Bus]
  end
  Web -->|HTTPS| GW
  Mob -->|HTTPS| GW
  GW --> API
  API -.->|lookup| Cache
  API -->|write| DB
  API ==>|publish| Bus`;

/** 16px stroke icons for the toolbar; decorative, so each button keeps its text or aria-label. */
function icon(paths: string, className = ""): string {
  return `<svg class="ico${className}" viewBox="0 0 16 16" aria-hidden="true" focusable="false">${paths}</svg>`;
}

const ICONS = {
  repo: icon('<circle cx="4.5" cy="3.5" r="1.8"/><circle cx="4.5" cy="12.5" r="1.8"/><circle cx="11.5" cy="5" r="1.8"/><path d="M4.5 5.3v5.4M11.5 6.8c0 2.6-3.5 2.6-7 3.9"/>'),
  import: icon('<path d="M8 2v7.5M5 7l3 3 3-3M2.5 10.5v3h11v-3"/>'),
  download: icon('<path d="M8 2v8.5M4.5 7.5 8 11l3.5-3.5M3 14h10"/>'),
  pause: icon('<path d="M5.5 3.5v9M10.5 3.5v9"/>', " i-pause"),
  play: icon('<path d="M5 3.5 12.5 8 5 12.5z"/>', " i-play"),
  save: icon('<path d="M2.5 2.5h8.5l2.5 2.5v8.5h-11zM5 2.5V6h5V2.5M5 13.5V9.5h6v4"/>'),
  chevron: icon('<path d="M4 6l4 4 4-4"/>'),
  star: icon('<path d="M8 2l1.8 3.8 4.2.5-3.1 2.9.8 4.1L8 11.2l-3.7 2.1.8-4.1L2 6.3l4.2-.5z"/>'),
};

/** One row of the MOTION panel. Each button writes `<key>: <value>` into the source. */
function motionRow(label: string, key: string, values: string[]): string {
  const buttons = values
    .map((value) => `<button data-motion-key="${key}" data-motion-value="${value}" aria-pressed="false">${value[0].toUpperCase()}${value.slice(1)}</button>`)
    .join("");
  return `<div class="motion-row"><span aria-hidden="true">${label}</span><div class="segmented" role="group" aria-label="${label}">${buttons}</div></div>`;
}

export function buildStudioHtml(opts: StudioHtmlOptions): string {
  const mode = opts.mode ?? "server";
  const moduleImportPath = opts.moduleImportPath ?? "./app/browser-core.js";
  const bootstrap = safeJsonForScript({
    mode,
    initialSource: opts.initialSource,
    fileName: opts.fileName ?? null,
    canSaveToDisk: opts.canSaveToDisk,
    version: opts.version,
    apiToken: opts.apiToken ?? null,
    templates: TEMPLATES,
    themes: THEME_NAMES,
    icons: ICON_NAMES,
    sampleMermaid: SAMPLE_MERMAID,
  });

  const engineSetupCode =
    mode === "static"
      ? `import * as WP from ${JSON.stringify(moduleImportPath)};
    async function apiRender(payload) {
      const { spec, errors } = WP.parseDiagram(payload.source || '');
      const effectiveTheme = payload.theme || spec.theme;
      const svg = WP.renderSvg(spec, {
        theme: effectiveTheme,
        speedMultiplier: payload.speedMultiplier || 1,
        paused: Boolean(payload.paused),
      });
      const previewSvg =
        effectiveTheme === 'auto'
          ? WP.renderSvg(spec, {
              theme: payload.previewMode === 'light' ? 'paper' : 'midnight',
              speedMultiplier: payload.speedMultiplier || 1,
              paused: Boolean(payload.paused),
            })
          : svg;
      const validation = WP.validateSvg(svg);
      return {
        svg,
        previewSvg,
        errors,
        validation,
        nodeCount: spec.nodes.length,
        edgeCount: spec.edges.length,
        motion: WP.describeMotion(spec, payload.speedMultiplier || 1),
      };
    }
    async function apiSetMotion(payload) {
      return { source: WP.updateMotionInSource(payload.source, payload.key, payload.value) };
    }
    async function apiMoveNode(payload) {
      return {
        source: WP.updateNodeGridInSource(payload.source, payload.nodeId, payload.col, payload.row),
      };
    }
    async function apiImportMermaid(mermaidText) {
      return WP.convertMermaidWithWarnings(mermaidText);
    }
    async function apiAnalyzeRepo(repoInput) {
      return await WP.analyzeGitHubRepo(repoInput);
    }`
      : `function apiHeaders() {
      return { 'Content-Type': 'application/json', 'X-Wirepulse-Token': BOOT.apiToken };
    }
    async function apiRender(payload) {
      const res = await fetch('/api/render', {
        method: 'POST',
        headers: apiHeaders(),
        body: JSON.stringify(payload),
      });
      return await res.json();
    }
    async function apiMoveNode(payload) {
      const res = await fetch('/api/move-node', {
        method: 'POST',
        headers: apiHeaders(),
        body: JSON.stringify(payload),
      });
      return await res.json();
    }
    async function apiSetMotion(payload) {
      const res = await fetch('/api/set-motion', {
        method: 'POST',
        headers: apiHeaders(),
        body: JSON.stringify(payload),
      });
      return await res.json();
    }
    async function apiImportMermaid(mermaidText) {
      const res = await fetch('/api/import-mermaid', {
        method: 'POST',
        headers: apiHeaders(),
        body: JSON.stringify({ mermaid: mermaidText }),
      });
      return await res.json();
    }
    async function apiAnalyzeRepo(repoInput) {
      const res = await fetch('/api/analyze-repo', {
        method: 'POST',
        headers: apiHeaders(),
        body: JSON.stringify({ repo: repoInput }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to analyze repository');
      return data;
    }`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>wirepulse studio — Animated Architecture SVGs for GitHub READMEs</title>
  <meta name="description" content="Free zero-JS animated architecture SVG compiler and visual studio built natively for GitHub READMEs. Import Mermaid diagrams or author clean .wp DSL." />
  <style>
    :root {
      color-scheme: dark;
      --bg: #090c0a;
      --panel: #101411;
      --surface: #171d18;
      --surface-hover: #1e261f;
      --border: #252d26;
      --input-border: #5f6b60;
      --text: #f7f9f5;
      --muted: #929b91;
      --accent: #bef264;
      --accent-hover: #d0f78c;
      --ok: #bef264;
      --warn: #fbbf24;
      --error: #fb7185;
      --radius: 6px;
      --control-h: 30px;
      --mono: ui-monospace, SFMono-Regular, 'SF Mono', Menlo, Consolas, monospace;
      --sans: system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
    }

    * { box-sizing: border-box; margin: 0; padding: 0; scrollbar-width: thin; scrollbar-color: var(--input-border) transparent; }
    html, body { height: 100%; background: var(--bg); color: var(--text); font-family: var(--sans); overflow: hidden; }

    .app {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      grid-template-rows: auto minmax(0, 1fr) 28px;
      height: 100vh;
      height: 100dvh;
    }

    /* Controls */
    button, select, input, a.btn-link {
      font: 500 12px/1 var(--sans);
      color: var(--text);
      background: var(--surface);
      border: 1px solid transparent;
      border-radius: var(--radius);
      height: var(--control-h);
      padding: 0 10px;
    }
    button, a.btn-link {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      white-space: nowrap;
      text-decoration: none;
      cursor: pointer;
      transition: background-color 0.12s, border-color 0.12s, color 0.12s;
    }
    select, input { border-color: var(--input-border); }
    select { cursor: pointer; padding: 0 6px; min-width: 0; }
    button:hover, a.btn-link:hover { background: var(--surface-hover); }
    /* Field borders stay at 3:1 or better, so their hover brightens the border, not the fill. */
    select:hover, input:hover { border-color: var(--muted); }
    button:active, a.btn-link:active { background: var(--border); }
    button:disabled, button:disabled:hover { cursor: default; opacity: 0.6; background: var(--surface); }
    ::placeholder { color: var(--muted); }
    button:focus-visible, select:focus-visible, input:focus-visible, textarea:focus-visible, a:focus-visible {
      outline: 2px solid var(--accent);
      outline-offset: 2px;
    }
    button[aria-pressed="true"], button.active, button.primary { color: var(--accent); border-color: var(--accent); }
    .ico { width: 14px; height: 14px; flex: none; fill: none; stroke: currentColor; stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round; }

    /* Header */
    .topbar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px 12px;
      padding: 9px 12px;
      background: var(--panel);
      border-bottom: 1px solid var(--border);
      z-index: 35;
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 8px;
      margin-right: 4px;
      color: var(--text);
      text-decoration: none;
      white-space: nowrap;
    }
    .brand-mark { width: 24px; height: 24px; flex: none; }
    .brand-name { display: flex; flex-direction: column; gap: 1px; }
    .brand-title { font-size: 14px; font-weight: 700; letter-spacing: -0.01em; line-height: 1.1; }
    .brand-by { font-size: 10px; color: var(--muted); line-height: 1.1; }
    .brand-version { font-family: var(--mono); color: var(--muted); }
    .toolbar-group { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
    .topbar .toolbar-group + .toolbar-group { border-left: 1px solid var(--border); padding-left: 12px; }
    .topbar .toolbar-end { margin-left: auto; display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 8px 12px; }
    #template-select { width: 148px; }
    #btn-play { min-width: 76px; }
    #btn-play .i-play, #btn-play.active .i-pause { display: none; }
    #btn-play.active .i-play { display: block; }
    #btn-export-svg { background: var(--accent); border-color: var(--accent); color: var(--bg); font-weight: 650; }
    #btn-export-svg:hover { background: var(--accent-hover); border-color: var(--accent-hover); }
    #btn-export-svg:active { background: #a3d650; border-color: #a3d650; }
    a.star-btn { background: transparent; color: var(--muted); }
    a.star-btn:hover { color: var(--text); }

    /* Workspace */
    .workspace {
      display: grid;
      grid-template-columns: clamp(320px, 32vw, 460px) minmax(0, 1fr);
      grid-template-rows: minmax(0, 1fr);
      min-height: 0;
      overflow: hidden;
    }
    .editor-pane {
      display: flex;
      flex-direction: column;
      min-width: 0;
      min-height: 0;
      background: var(--panel);
      border-right: 1px solid var(--border);
    }
    .pane-header, .preview-controls {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      min-height: 44px;
      padding: 6px 12px;
      border-bottom: 1px solid var(--border);
    }
    #editor-filename { font: 500 12px var(--mono); color: var(--muted); }
    .quick-bar { display: flex; flex-wrap: wrap; gap: 4px; }
    .quick-btn, .icon-chip { --control-h: 26px; padding: 0 8px; font-family: var(--mono); font-size: 11px; }
    textarea#dsl-editor, textarea#mermaid-input {
      width: 100%;
      background: var(--bg);
      color: var(--text);
      font: 12.5px/1.7 var(--mono);
      tab-size: 2;
    }
    textarea#dsl-editor {
      flex: 1;
      min-height: 0;
      resize: none;
      border: none;
      padding: 14px 16px;
      white-space: pre;
      overflow: auto;
    }
    textarea#dsl-editor:focus-visible, .canvas-stage:focus-visible { outline: 1px solid var(--accent); outline-offset: -1px; }
    .errors-panel {
      display: none;
      max-height: 110px;
      overflow-y: auto;
      padding: 8px 16px;
      background: var(--panel);
      border-top: 1px solid var(--error);
      font: 11.5px/1.6 var(--mono);
      color: var(--error);
    }
    .errors-panel.visible { display: block; }

    /* Motion panel */
    .motion-panel { flex: none; border-top: 1px solid var(--border); font-size: 12px; }
    .motion-panel summary {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 9px 12px;
      cursor: pointer;
      font: 600 11px var(--mono);
      letter-spacing: 0.08em;
      list-style: none;
    }
    .motion-panel summary::-webkit-details-marker { display: none; }
    .motion-panel summary:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
    .motion-panel summary .ico { color: var(--muted); }
    .motion-panel[open] summary .ico { transform: rotate(180deg); }
    .motion-body { display: flex; flex-direction: column; gap: 8px; padding: 0 12px 10px; }
    .motion-row { display: flex; align-items: center; gap: 8px; }
    .motion-row > span { flex: none; width: 60px; color: var(--muted); }
    .motion-row .segmented { flex: 1; min-width: 0; }
    .motion-row button { --control-h: 26px; flex: 1; min-width: 0; padding: 0 2px; font-size: 11.5px; }
    .motion-toggle { display: flex; align-items: center; gap: 8px; cursor: pointer; }
    .motion-toggle input { width: 14px; height: 14px; padding: 0; accent-color: var(--accent); }
    .motion-foot { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-height: 26px; }
    #motion-status { font: 11px/1.5 var(--mono); color: var(--muted); }
    #btn-motion-reset { --control-h: 26px; font-size: 11.5px; }
    #btn-motion-reset[hidden] { display: none; }
    /* Studio-only stand-in for prefers-reduced-motion; exports are taken without this class. */
    .preview-reduced .wp-m { display: none; }
    .preview-reduced :is(.wp-edge-flow, .wp-led-ring, .wp-live-dot) { animation: none !important; }
    .preview-reduced .wp-sequence-packets { display: none; }

    /* Preview */
    .preview-pane {
      display: flex;
      flex-direction: column;
      min-width: 0;
      min-height: 0;
      position: relative;
    }
    .preview-controls { background: var(--panel); }
    .segmented { display: flex; }
    .segmented > * { border-radius: 0; margin-left: -1px; position: relative; border-color: var(--border); }
    .segmented > :first-child { border-radius: var(--radius) 0 0 var(--radius); margin-left: 0; }
    .segmented > :last-child { border-radius: 0 var(--radius) var(--radius) 0; }
    .segmented > [aria-pressed="true"] { border-color: var(--accent); }
    .segmented > [aria-pressed="true"], .segmented > :focus-visible { z-index: 1; }
    #btn-zoom-out, #btn-zoom-in { width: var(--control-h); padding: 0; font-size: 15px; }
    #zoom-label {
      display: flex;
      align-items: center;
      justify-content: center;
      min-width: 48px;
      border-block: 1px solid var(--border);
      font: 11.5px var(--mono);
      color: var(--muted);
    }
    .canvas-stage {
      flex: 1;
      display: flex;
      overflow: auto;
      scrollbar-gutter: stable;
      padding: 32px;
      background: var(--bg);
    }
    /* The card mimics a GitHub README, so it keeps GitHub's colors rather than the Studio's. */
    .readme-card {
      min-width: min(100%, 360px);
      flex-shrink: 0;
      /* Auto margins center the card but, unlike justify-content, never push overflow out of scroll reach. */
      margin: auto;
      padding: 16px;
      border: 1px solid #30363d;
      border-radius: 8px;
      background: #0d1117;
    }
    .readme-label {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 0 12px;
      /* The label follows the diagram width instead of dictating it. */
      width: 0;
      min-width: 100%;
      margin-bottom: 12px;
      font: 11px var(--mono);
      color: #8b949e;
    }
    .canvas-stage.gh-light .readme-card { border-color: #d0d7de; background: #ffffff; }
    .canvas-stage.gh-light .readme-label { color: #57606a; }
    #svg-container { margin: 0 auto; user-select: none; }
    #svg-container svg { display: block; width: 100%; height: auto; }
    #svg-container g.wp-node { cursor: grab; }
    #svg-container g.wp-node:active { cursor: grabbing; }
    #svg-container svg[data-wp-mode="sequence"] g.wp-node { cursor: default; }
    #svg-container g.wp-node:hover .wp-node-card { stroke: var(--accent); stroke-width: 1.75; }
    .canvas-stage.gh-light #svg-container g.wp-node:hover .wp-node-card { stroke: #4d7c0f; }

    /* Popovers: icon drawer and Copy README menu */
    .icon-drawer, .copy-menu-items {
      display: none;
      background: var(--panel);
      border: 1px solid var(--input-border);
      border-radius: 8px;
      box-shadow: 0 6px 16px rgba(0, 0, 0, 0.4);
    }
    .icon-drawer {
      position: absolute;
      top: 50px;
      left: 12px;
      right: 12px;
      max-height: 220px;
      overflow-y: auto;
      padding: 12px;
      z-index: 30;
    }
    .icon-drawer.open { display: block; }
    .drawer-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; font-size: 12px; }
    .icon-grid { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 10px; }
    .copy-menu { display: inline-flex; }
    .copy-menu-items {
      /* Fixed and placed by placeCopyMenu(), so it stays inside the viewport. */
      position: fixed;
      flex-direction: column;
      gap: 2px;
      min-width: 230px;
      max-width: calc(100vw - 16px);
      padding: 4px;
      z-index: 40;
    }
    .copy-menu-items.open { display: flex; }
    .copy-menu-items button { width: 100%; justify-content: flex-start; background: transparent; }
    .copy-menu-items button:hover { background: var(--surface-hover); }

    /* Modals */
    dialog.modal {
      margin: auto;
      width: min(620px, calc(100vw - 32px));
      max-height: calc(100dvh - 32px);
      overflow-y: auto;
      color: var(--text);
      background: var(--panel);
      border: 1px solid var(--input-border);
      border-radius: 10px;
    }
    dialog.modal::backdrop { background: rgba(5, 7, 5, 0.8); }
    .modal-box { display: flex; flex-direction: column; gap: 12px; padding: 20px; }
    .modal-box h2 { font-size: 15px; font-weight: 650; }
    .modal-box p { font-size: 12.5px; color: var(--muted); line-height: 1.55; }
    .modal-box code { font-family: var(--mono); color: var(--text); }
    .modal-actions { display: flex; justify-content: flex-end; gap: 8px; }
    input.repo-input { width: 100%; --control-h: 36px; background: var(--bg); font-family: var(--mono); font-size: 13px; }
    textarea#mermaid-input {
      height: 220px;
      resize: vertical;
      padding: 12px;
      border: 1px solid var(--input-border);
      border-radius: var(--radius);
    }
    .repo-error { display: none; font: 11.5px var(--mono); color: var(--error); }
    .repo-error.visible { display: block; }

    /* Status bar */
    .statusbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 0 12px;
      overflow: hidden;
      white-space: nowrap;
      background: var(--panel);
      border-top: 1px solid var(--border);
      font: 11px var(--mono);
      color: var(--muted);
    }
    .status-items { display: flex; align-items: center; gap: 14px; }
    .badge-ok::before, .badge-err::before {
      content: '';
      display: inline-block;
      width: 6px;
      height: 6px;
      margin-right: 6px;
      border-radius: 50%;
      background: var(--ok);
      vertical-align: 1px;
    }
    .badge-err { color: var(--error); }
    .badge-err::before { background: var(--error); }

    /* Toast */
    .toast {
      position: fixed;
      right: 12px;
      bottom: 40px;
      max-width: min(420px, calc(100vw - 24px));
      padding: 10px 14px;
      background: var(--surface);
      border: 1px solid var(--input-border);
      border-left: 3px solid var(--accent);
      border-radius: var(--radius);
      font-size: 12.5px;
      line-height: 1.45;
      opacity: 0;
      pointer-events: none;
      z-index: 100;
      transition: opacity 0.15s;
    }
    .toast.show { opacity: 1; }
    /* Only the link takes clicks, and it leaves the tab order when the toast fades. */
    .toast a { color: var(--accent); visibility: hidden; }
    .toast.show a { visibility: visible; pointer-events: auto; }
    .toast.warn { border-left-color: var(--warn); color: var(--warn); }
    .toast.error { border-left-color: var(--error); color: var(--error); }

    @media (max-width: 1360px) {
      .wide { display: none; }
    }
    @media (pointer: coarse) {
      button, select, input, a.btn-link { --control-h: 36px; }
    }
    @media (max-width: 960px) {
      .workspace { grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(0, 1fr) minmax(0, 1fr); }
      .topbar .toolbar-group + .toolbar-group { border-left: none; padding-left: 0; }
      .editor-pane { border-right: none; border-bottom: 1px solid var(--border); }
      .canvas-stage { padding: 16px; }
    }
    @media (max-width: 640px) {
      .app { grid-template-rows: auto minmax(0, 1fr) 24px; }
      button, select, input, a.btn-link { --control-h: 36px; }
      .quick-btn, .icon-chip, .motion-row button, #btn-motion-reset { --control-h: 32px; }
      /* Flatten the wrappers so three rows can be filled in DOM (and therefore tab) order. */
      .topbar { gap: 6px; padding: 8px; }
      .topbar .toolbar-end, .topbar .toolbar-group { display: contents; }
      .brand { margin-right: 0; }
      .topbar > .toolbar-group:first-of-type::after { content: ''; width: 100%; margin-top: -6px; }
      #template-select { flex: 1; width: 0; }
      #theme-select { flex: 1; width: 0; }
      #template-select { padding: 0 2px; }
      #btn-from-repo, #btn-import-mermaid { padding: 0 6px; }
      #btn-from-repo .ico, #btn-import-mermaid .ico, .optional { display: none; }
      .topbar > .toolbar-group:nth-of-type(2)::after { content: ''; width: 100%; margin-top: -6px; }
      #btn-save, #btn-copy-md, #btn-export-png, #btn-export-webm { padding: 0 8px; }
      #btn-export-svg { flex: 1; padding: 0 6px; }
      a.star-btn { width: 36px; padding: 0; }
      a.star-btn span { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
      .pane-header, .preview-controls { gap: 6px; padding: 5px 8px; }
      textarea#dsl-editor { padding: 10px 12px; }
      .canvas-stage { padding: 8px; }
      .readme-card { padding: 8px; }
      .readme-label { justify-content: flex-end; margin-bottom: 8px; }
      .readme-label > :first-child { display: none; }
      .statusbar > :last-child { display: none; }
      .can-save a.star-btn { display: none; }
    }
    @media (prefers-reduced-motion: reduce) {
      /* Studio chrome only. The diagram SVG carries its own reduced-motion rule. */
      button, select, input, a.btn-link, .toast { transition: none; }
    }
  </style>
</head>
<body>
  <div class="app">
    <header class="topbar">
      <a class="brand" href="https://github.com/Rynia/wirepulse" target="_blank" rel="noopener">
        <svg class="brand-mark" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect width="24" height="24" rx="5" fill="#bef264"/><path d="M3 12h4l3-6 4 12 3-6h4" fill="none" stroke="#090c0a" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
        <span class="brand-name">
          <span class="brand-title">wirepulse</span>
          <span class="brand-by">Rynia Studios · <span class="brand-version" id="version-tag">studio</span></span>
        </span>
      </a>

      <div class="toolbar-group" role="group" aria-label="Input">
        <select id="template-select" title="Load a starter architecture template" aria-label="Template"></select>
        <button id="btn-from-repo" aria-label="From GitHub Repo" title="Paste any public GitHub repo URL to auto-generate its animated SVG">${ICONS.repo}<span><span class="wide">From GitHub </span>Repo</span></button>
        <button id="btn-import-mermaid" aria-label="Import Mermaid" title="Paste a static Mermaid flowchart and animate it instantly">${ICONS.import}<span><span class="wide">Import </span>Mermaid</span></button>
      </div>

      <div class="toolbar-group" role="group" aria-label="Appearance">
        <select id="theme-select" title="Override diagram theme" aria-label="Diagram theme"></select>
        <button id="btn-play" title="Pause or resume SVG animations">${ICONS.pause}${ICONS.play}<span id="play-label">Pause</span></button>
        <select id="speed-select" title="Animation speed multiplier" aria-label="Animation speed">
          <option value="0.5">0.5x</option>
          <option value="1" selected>1.0x</option>
          <option value="1.5">1.5x</option>
          <option value="2">2.0x</option>
        </select>
      </div>

      <div class="toolbar-end">
        <div class="toolbar-group" role="group" aria-label="Export">
          <button id="btn-save" style="display:none;" title="Save to disk (Ctrl+S)" aria-label="Save">${ICONS.save}<span class="optional">Save</span></button>
          <div class="copy-menu">
            <button id="btn-copy-md" aria-controls="copy-menu-items" aria-expanded="false" title="Copy a GitHub README embed snippet (Light+Dark picture or auto-theme Markdown)" aria-label="Copy README">Copy<span class="optional">README</span>${ICONS.chevron}</button>
            <div id="copy-menu-items" class="copy-menu-items">
              <button id="btn-copy-md-picture" title="Dark/light-aware <picture> snippet with two SVG files">Light + Dark (&lt;picture&gt;)</button>
              <button id="btn-copy-md-markdown" title="Single-line Markdown image using the auto-themed SVG">Markdown (auto theme)</button>
            </div>
          </div>
          <button id="btn-export-png" title="Export crisp 2x Retina PNG">PNG</button>
          <button id="btn-export-webm" title="Record 3.5s animated WebM video">WebM</button>
          <button id="btn-export-svg" title="Download pure zero-JS animated SVG">${ICONS.download}Download SVG</button>
        </div>
        <a class="btn-link star-btn" href="https://github.com/Rynia/wirepulse" target="_blank" rel="noopener">${ICONS.star}<span>Star</span></a>
      </div>
    </header>

    <main class="workspace">
      <section class="editor-pane">
        <div class="pane-header">
          <span id="editor-filename">diagram.wp</span>
          <div class="quick-bar">
            <button class="quick-btn" id="btn-add-node">+ Node</button>
            <button class="quick-btn" id="btn-add-edge">+ Edge</button>
            <button class="quick-btn" id="btn-add-group">+ Group</button>
            <button class="quick-btn" id="btn-icons" aria-expanded="false" aria-controls="icon-drawer">Icons</button>
          </div>
        </div>
        <textarea id="dsl-editor" spellcheck="false" aria-label="Wirepulse Diagram DSL Editor"></textarea>
        <details id="motion-panel" class="motion-panel" open>
          <summary>MOTION${ICONS.chevron}</summary>
          <div class="motion-body">
            ${motionRow("Flow", "flow", ["packet", "pulse", "comet", "dash", "solid"])}
            ${motionRow("Sequence", "motion", ["parallel", "cascade"])}
            ${motionRow("Speed", "speed", ["slow", "normal", "fast"])}
            <label class="motion-toggle" title="Studio preview only. Exported SVGs follow each viewer's own setting."><input type="checkbox" id="motion-reduced" />Preview reduced motion</label>
            <div class="motion-foot">
              <span id="motion-status" role="status"></span>
              <button id="btn-motion-reset" title="Remove motion: and flow: from the source" hidden>Reset</button>
            </div>
          </div>
        </details>
        <div id="errors-panel" class="errors-panel" role="status"></div>
      </section>

      <section class="preview-pane">
        <div class="preview-controls">
          <div class="toolbar-group">
            <div class="segmented" role="group" aria-label="Preview background">
              <button id="btn-gh-dark" aria-pressed="true" aria-label="GitHub Dark"><span><span class="wide">GitHub </span>Dark</span></button>
              <button id="btn-gh-light" aria-pressed="false" aria-label="GitHub Light"><span><span class="wide">GitHub </span>Light</span></button>
            </div>
            <button id="btn-share">Share URL</button>
          </div>
          <div class="segmented" role="group" aria-label="Zoom">
            <button id="btn-zoom-out" aria-label="Zoom out">−</button>
            <span id="zoom-label" role="status" aria-label="Zoom level">100%</span>
            <button id="btn-zoom-in" aria-label="Zoom in">+</button>
            <button id="btn-zoom-reset">Fit</button>
          </div>
        </div>

        <div id="icon-drawer" class="icon-drawer" role="region" aria-label="Icon reference">
          <div class="drawer-head">
            <strong>Built-in Inline Vector Icons (click to copy)</strong>
            <button class="quick-btn" id="btn-close-icons">Close</button>
          </div>
          <div id="icon-grid" class="icon-grid"></div>
        </div>

        <div id="canvas-stage" class="canvas-stage" tabindex="0" role="region" aria-label="Diagram preview">
          <div class="readme-card">
            <div class="readme-label">
              <span>README.md preview</span>
              <span id="preview-hint">Drag any node to snap to grid</span>
            </div>
            <div id="svg-container"></div>
          </div>
        </div>
      </section>
    </main>

    <footer class="statusbar">
      <div class="status-items">
        <span id="csp-status" class="badge-ok">GitHub CSP Safe (0 scripts)</span>
        <span id="size-status">0.0 KB</span>
        <span id="counts-status">0 nodes · 0 edges</span>
      </div>
      <div>wirepulse · 100% client-side · zero-JS SVG</div>
    </footer>
  </div>

  <!-- From GitHub Repo Modal -->
  <dialog id="repo-modal" class="modal" aria-labelledby="repo-modal-title">
    <div class="modal-box">
      <h2 id="repo-modal-title">Generate Animated SVG from Any GitHub Repo</h2>
      <p>Paste any public GitHub repository URL or <code>owner/repo</code>. wirepulse inspects its structure and manifests (<code>package.json</code>, <code>Dockerfile</code>, <code>requirements.txt</code>, etc.) right in your browser—zero backend, zero auth.</p>
      <input id="repo-input" class="repo-input" type="text" aria-label="GitHub repository URL or owner/repo" placeholder="e.g. Rynia/wirepulse or https://github.com/expressjs/express" value="Rynia/wirepulse" />
      <div class="quick-bar">
        <button type="button" class="quick-btn repo-sample" data-repo="Rynia/wirepulse">Rynia/wirepulse</button>
        <button type="button" class="quick-btn repo-sample" data-repo="expressjs/express">expressjs/express</button>
      </div>
      <div id="repo-error" class="repo-error" role="alert"></div>
      <div class="modal-actions">
        <button id="btn-repo-cancel">Cancel</button>
        <button id="btn-repo-generate" class="primary">Generate Animated SVG</button>
      </div>
    </div>
  </dialog>

  <!-- Mermaid Import Modal -->
  <dialog id="mermaid-modal" class="modal" aria-labelledby="mermaid-modal-title">
    <div class="modal-box">
      <h2 id="mermaid-modal-title">Upgrade Mermaid Flowchart → Animated SVG</h2>
      <p>Paste any Mermaid <code>flowchart</code> or <code>graph</code> below. wirepulse automatically infers developer icons, semantic colors, cluster groups, and animated packet flows.</p>
      <textarea id="mermaid-input" spellcheck="false" aria-label="Mermaid flowchart source"></textarea>
      <div class="modal-actions">
        <button id="btn-mermaid-cancel">Cancel</button>
        <button id="btn-mermaid-convert" class="primary">Convert &amp; Animate</button>
      </div>
    </div>
  </dialog>

  <div id="toast" class="toast" role="status" aria-live="polite"></div>

  <script type="module">
    const BOOT = ${bootstrap};
    ${engineSetupCode}

    const editor = document.getElementById('dsl-editor');
    const svgContainer = document.getElementById('svg-container');
    const errorsPanel = document.getElementById('errors-panel');
    const templateSelect = document.getElementById('template-select');
    const themeSelect = document.getElementById('theme-select');
    const speedSelect = document.getElementById('speed-select');
    const canvasStage = document.getElementById('canvas-stage');
    const cspStatus = document.getElementById('csp-status');
    const sizeStatus = document.getElementById('size-status');
    const countsStatus = document.getElementById('counts-status');
    const zoomLabel = document.getElementById('zoom-label');
    const toastEl = document.getElementById('toast');
    const iconDrawer = document.getElementById('icon-drawer');
    const iconGrid = document.getElementById('icon-grid');
    const btnPlay = document.getElementById('btn-play');
    const btnSave = document.getElementById('btn-save');
    const btnGhDark = document.getElementById('btn-gh-dark');
    const btnGhLight = document.getElementById('btn-gh-light');
    const mermaidModal = document.getElementById('mermaid-modal');
    const mermaidInput = document.getElementById('mermaid-input');
    const repoModal = document.getElementById('repo-modal');
    const repoInput = document.getElementById('repo-input');
    const repoError = document.getElementById('repo-error');
    const btnRepoGenerate = document.getElementById('btn-repo-generate');

    const motionPanel = document.getElementById('motion-panel');
    const motionButtons = motionPanel.querySelectorAll('[data-motion-key]');
    const motionStatus = document.getElementById('motion-status');
    const btnMotionReset = document.getElementById('btn-motion-reset');

    let currentSvg = '';
    let currentSvgPaused = false;
    let isPaused = false;
    let zoom = 1;
    let renderTimer = null;
    let ghPreviewMode = 'dark';
    let importWarnings = [];

    document.getElementById('version-tag').textContent = 'v' + BOOT.version;
    if (BOOT.fileName) {
      document.getElementById('editor-filename').textContent = BOOT.fileName;
    }
    if (BOOT.canSaveToDisk) {
      btnSave.style.display = 'inline-flex';
      document.querySelector('.topbar').classList.add('can-save');
    }
    mermaidInput.value = BOOT.sampleMermaid;

    const shareLink = document.createElement('a');
    shareLink.href = 'https://ryniastudios.com.tr/discord/github';
    shareLink.target = '_blank';
    shareLink.rel = 'noopener noreferrer';
    shareLink.textContent = 'Share it in #wirepulse ↗';

    function hideToast() {
      // Do not pull the link away from someone who is about to use it.
      if (toastEl.matches(':hover, :focus-within')) toastEl._t = setTimeout(hideToast, 1000);
      else toastEl.classList.remove('show');
    }

    /** kind: undefined, 'warn', 'error', or 'share' (appends the community link). */
    function showToast(msg, kind) {
      toastEl.textContent = msg;
      if (kind === 'share') toastEl.append(' · ', shareLink);
      toastEl.classList.toggle('warn', kind === 'warn');
      toastEl.classList.toggle('error', kind === 'error');
      toastEl.classList.add('show');
      clearTimeout(toastEl._t);
      toastEl._t = setTimeout(hideToast, kind ? 6000 : 2600);
    }

    async function copyText(text, okMsg, failMsg, okKind) {
      try {
        // Undefined on insecure origins, where writeText would otherwise be skipped silently.
        if (!navigator.clipboard) throw new Error('Clipboard API unavailable');
        await navigator.clipboard.writeText(text);
      } catch {
        showToast(failMsg, 'error');
        return false;
      }
      showToast(okMsg, okKind);
      return true;
    }

    // Populate Templates
    const defaultOpt = document.createElement('option');
    defaultOpt.value = '';
    defaultOpt.textContent = 'Templates…';
    templateSelect.appendChild(defaultOpt);
    for (const tpl of BOOT.templates) {
      const opt = document.createElement('option');
      opt.value = tpl.id;
      opt.textContent = tpl.name;
      templateSelect.appendChild(opt);
    }

    // Populate Themes
    const themeAuto = document.createElement('option');
    themeAuto.value = '';
    themeAuto.textContent = 'Theme: From DSL';
    themeSelect.appendChild(themeAuto);
    for (const th of BOOT.themes) {
      const opt = document.createElement('option');
      opt.value = th;
      opt.textContent = 'Theme: ' + th;
      themeSelect.appendChild(opt);
    }

    // Populate Icons Drawer
    for (const iconName of BOOT.icons) {
      const chip = document.createElement('button');
      chip.className = 'icon-chip';
      chip.textContent = iconName;
      chip.onclick = () => copyText(
        'icon=' + iconName,
        'Copied icon=' + iconName,
        'Could not copy. Type icon=' + iconName + ' manually.'
      );
      iconGrid.appendChild(chip);
    }

    function loadInitialSource() {
      const hash = window.location.hash;
      if (hash.startsWith('#wp=')) {
        try {
          const decoded = decodeURIComponent(escape(atob(hash.slice(4))));
          if (decoded.trim()) return decoded;
        } catch {}
      }
      return BOOT.initialSource;
    }
    editor.value = loadInitialSource();

    async function renderNow() {
      const payload = {
        source: editor.value,
        theme: themeSelect.value || undefined,
        speedMultiplier: Number(speedSelect.value) || 1,
        paused: isPaused,
        previewMode: ghPreviewMode,
      };
      try {
        const data = await apiRender(payload);
        currentSvg = data.svg || '';
        currentSvgPaused = payload.paused;
        svgContainer.innerHTML = data.previewSvg || currentSvg;
        applyZoom();
        attachNodeDragHandlers();

        const diagnostics = (data.errors || [])
          .map((e) => 'Line ' + e.line + ': ' + e.message)
          .concat(importWarnings.map((w) => 'Import warning, Mermaid line ' + w.line + ': ' + w.message))
          .concat((data.motion?.warnings || []).map((w) => 'Motion: ' + w.message));
        const diagnosticText = diagnostics.join(String.fromCharCode(10));
        if (errorsPanel.textContent !== diagnosticText) errorsPanel.textContent = diagnosticText;
        errorsPanel.style.whiteSpace = 'pre-line';
        errorsPanel.classList.toggle('visible', diagnostics.length > 0);

        const val = data.validation;
        if (val && val.githubSafe) {
          cspStatus.textContent = 'GitHub CSP Safe (0 scripts)';
          cspStatus.className = 'badge-ok';
        } else {
          cspStatus.textContent = 'CSP Issue Detected';
          cspStatus.className = 'badge-err';
        }
        sizeStatus.textContent = ((val?.bytes || currentSvg.length) / 1024).toFixed(1) + ' KB';
        countsStatus.textContent =
          (data.nodeCount || 0) + ' nodes · ' + (data.edgeCount || 0) + ' edges';
        if (data.motion) showMotion(data.motion);
      } catch (err) {
        showToast('Render error: ' + err.message);
      }
    }

    function motionSummary(motion) {
      if (!motion.enabled) return 'Classic animation. Pick a flow or sequence.';
      const parts = motion.stages
        ? [motion.stages + (motion.stages === 1 ? ' stage' : ' stages'), (motion.loopMs / 1000).toFixed(1) + 's loop']
        : ['Static'];
      parts.push('Zero JS');
      // Explains why a new global flow may leave some edges as they are.
      if (motion.overrides) parts.push(motion.overrides + (motion.overrides === 1 ? ' edge sets' : ' edges set') + ' own flow');
      return parts.join(' · ');
    }

    // The source is the only state: the panel shows what the last render parsed from it.
    function showMotion(motion) {
      const current = {
        flow: motion.enabled ? motion.flow : null,
        motion: motion.enabled ? motion.mode : null,
        speed: motion.speed,
      };
      motionButtons.forEach((btn) => {
        btn.setAttribute('aria-pressed', String(current[btn.dataset.motionKey] === btn.dataset.motionValue));
      });
      btnMotionReset.hidden = !motion.directives;
      const summary = motionSummary(motion);
      if (motionStatus.textContent !== summary) motionStatus.textContent = summary;
    }

    async function setMotion(changes) {
      let source = editor.value;
      for (const [key, value] of changes) {
        const updated = await apiSetMotion({ source, key, value });
        if (typeof updated.source !== 'string') {
          showToast('Could not update the source' + (updated.error ? ': ' + updated.error : ''), 'error');
          return;
        }
        source = updated.source;
      }
      editor.value = source;
      await renderNow();
    }
    motionButtons.forEach((btn) => {
      btn.addEventListener('click', () => setMotion([[btn.dataset.motionKey, btn.dataset.motionValue]]));
    });
    btnMotionReset.addEventListener('click', async () => {
      await setMotion([['motion', null], ['flow', null]]);
      // The button is hidden now, so hand its focus on.
      motionPanel.querySelector('summary').focus();
    });
    document.getElementById('motion-reduced').addEventListener('change', (e) => {
      svgContainer.classList.toggle('preview-reduced', e.target.checked);
    });
    // Stacked layout: leave the room to the editor until the panel is asked for.
    if (window.matchMedia('(max-width: 960px)').matches) motionPanel.open = false;

    function scheduleRender() {
      clearTimeout(renderTimer);
      renderTimer = setTimeout(renderNow, 90);
    }

    function attachNodeDragHandlers() {
      const svgEl = svgContainer.querySelector('svg');
      if (!svgEl) return;
      const sequence = svgEl.getAttribute('data-wp-mode') === 'sequence';
      document.getElementById('preview-hint').textContent = sequence
        ? 'Edit actor order in the source' : 'Drag any node to snap to grid';
      if (sequence) return;
      const nodes = svgEl.querySelectorAll('g.wp-node');

      nodes.forEach((g) => {
        g.addEventListener('touchstart', (ev) => ev.preventDefault(), { passive: false });
        g.addEventListener('pointerdown', (ev) => {
          ev.preventDefault();
          const nodeId = g.getAttribute('data-node-id');
          const origCol = Number(g.getAttribute('data-col') || 0);
          const origRow = Number(g.getAttribute('data-row') || 0);
          // Map through the live screen matrix: it covers fit scaling, zoom and scrolling.
          const toSvgPoint = (e) =>
            new DOMPoint(e.clientX, e.clientY).matrixTransform(svgEl.getScreenCTM().inverse());
          const start = toSvgPoint(ev);
          let dx = 0;
          let dy = 0;

          const onMove = (moveEv) => {
            const point = toSvgPoint(moveEv);
            dx = point.x - start.x;
            dy = point.y - start.y;
            g.setAttribute('transform', 'translate(' + Math.round(dx) + ',' + Math.round(dy) + ')');
          };

          const stopDrag = () => {
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onUp);
            window.removeEventListener('pointercancel', stopDrag);
            g.removeAttribute('transform');
          };

          const onUp = async () => {
            stopDrag();

            if (Math.abs(dx) < 35 && Math.abs(dy) < 25) return;

            const stepX = Number(svgEl.getAttribute('data-wp-step-x')) || 316;
            const stepY = Number(svgEl.getAttribute('data-wp-step-y')) || 128;
            const deltaCol = Math.round(dx / stepX);
            const deltaRow = Math.round(dy / stepY);
            if (deltaCol === 0 && deltaRow === 0) return;

            const nextCol = Math.max(0, origCol + deltaCol);
            const nextRow = Math.max(0, origRow + deltaRow);

            const updated = await apiMoveNode({
              source: editor.value,
              nodeId,
              col: nextCol,
              row: nextRow,
            });
            if (updated.source) {
              editor.value = updated.source;
              showToast('Moved "' + nodeId + '" → col=' + nextCol + ' row=' + nextRow);
              renderNow();
            }
          };

          window.addEventListener('pointermove', onMove);
          window.addEventListener('pointerup', onUp);
          window.addEventListener('pointercancel', stopDrag);
        });
      });
    }

    // Event listeners
    editor.addEventListener('input', () => {
      importWarnings = [];
      scheduleRender();
    });
    themeSelect.addEventListener('change', renderNow);
    speedSelect.addEventListener('change', renderNow);

    templateSelect.addEventListener('change', () => {
      const tpl = BOOT.templates.find((t) => t.id === templateSelect.value);
      if (tpl) {
        editor.value = tpl.source;
        importWarnings = [];
        themeSelect.value = '';
        renderNow();
        showToast('Loaded template: ' + tpl.name);
      }
      templateSelect.value = '';
    });

    // From GitHub Repo modal
    document.getElementById('btn-from-repo').onclick = () => {
      repoError.classList.remove('visible');
      repoModal.showModal();
      repoInput.focus();
      repoInput.select();
    };
    document.getElementById('btn-repo-cancel').onclick = () => {
      repoModal.close();
    };
    repoModal.addEventListener('click', (e) => {
      if (e.target === repoModal) repoModal.close();
    });
    document.querySelectorAll('.repo-sample').forEach((btn) => {
      btn.onclick = () => { repoInput.value = btn.getAttribute('data-repo'); };
    });
    async function runRepoGenerate() {
      const val = repoInput.value.trim();
      if (!val) return;
      repoError.classList.remove('visible');
      btnRepoGenerate.disabled = true;
      btnRepoGenerate.textContent = 'Analyzing repo…';
      try {
        const res = await apiAnalyzeRepo(val);
        if (res && res.source) {
          editor.value = res.source;
          importWarnings = [];
          themeSelect.value = '';
          repoModal.close();
          await renderNow();
          showToast('Generated architecture for ' + (res.repoFullName || val) + '!');
        }
      } catch (err) {
        repoError.textContent = err instanceof Error ? err.message : String(err);
        repoError.classList.add('visible');
      } finally {
        btnRepoGenerate.disabled = false;
        btnRepoGenerate.textContent = 'Generate Animated SVG';
      }
    }
    btnRepoGenerate.onclick = runRepoGenerate;
    repoInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); runRepoGenerate(); }
    });

    // Mermaid import modal
    document.getElementById('btn-import-mermaid').onclick = () => {
      mermaidModal.showModal();
      mermaidInput.focus();
    };
    document.getElementById('btn-mermaid-cancel').onclick = () => {
      mermaidModal.close();
    };
    mermaidModal.addEventListener('click', (e) => {
      if (e.target === mermaidModal) mermaidModal.close();
    });
    document.getElementById('btn-mermaid-convert').onclick = async () => {
      // Untrimmed, so warning line numbers match what was pasted.
      const raw = mermaidInput.value;
      if (!raw.trim()) return;
      const converted = await apiImportMermaid(raw);
      if (converted.source) {
        editor.value = converted.source;
        importWarnings = converted.warnings || [];
        themeSelect.value = '';
        mermaidModal.close();
        await renderNow();
        showToast(
          importWarnings.length
            ? 'Converted with ' + importWarnings.length + ' import warning(s)'
            : 'Converted Mermaid → animated wirepulse SVG!'
        );
      }
    };

    btnPlay.addEventListener('click', () => {
      isPaused = !isPaused;
      document.getElementById('play-label').textContent = isPaused ? 'Play' : 'Pause';
      btnPlay.classList.toggle('active', isPaused);
      renderNow();
    });

    btnGhDark.addEventListener('click', () => {
      ghPreviewMode = 'dark';
      canvasStage.classList.remove('gh-light');
      btnGhDark.setAttribute('aria-pressed', 'true');
      btnGhLight.setAttribute('aria-pressed', 'false');
      renderNow();
    });

    btnGhLight.addEventListener('click', () => {
      ghPreviewMode = 'light';
      canvasStage.classList.add('gh-light');
      btnGhLight.setAttribute('aria-pressed', 'true');
      btnGhDark.setAttribute('aria-pressed', 'false');
      renderNow();
    });

    // Zoom changes the layout width (not a transform), so the stage can scroll to every part.
    // 100% means "fit": natural size, or narrower when the stage is. The <svg> is left untouched
    // because PNG and WebM export serialize it.
    function applyZoom() {
      const svgEl = svgContainer.querySelector('svg');
      if (svgEl) {
        const px = (el, prop) => parseFloat(getComputedStyle(el)[prop]) || 0;
        const inset = (el) => px(el, 'paddingLeft') + px(el, 'paddingRight') +
          px(el, 'borderLeftWidth') + px(el, 'borderRightWidth');
        const available = canvasStage.clientWidth - inset(canvasStage) - inset(svgContainer.parentElement);
        const natural = Number(svgEl.getAttribute('width')) || available;
        svgContainer.style.width = Math.max(1, Math.min(natural, available) * zoom) + 'px';
      }
      // Only write on change: this is a live region and applyZoom() runs after every render.
      const label = Math.round(zoom * 100) + '%';
      if (zoomLabel.textContent !== label) zoomLabel.textContent = label;
    }
    document.getElementById('btn-zoom-in').onclick = () => { zoom = Math.min(2, zoom + 0.15); applyZoom(); };
    document.getElementById('btn-zoom-out').onclick = () => { zoom = Math.max(0.4, zoom - 0.15); applyZoom(); };
    document.getElementById('btn-zoom-reset').onclick = () => { zoom = 1; applyZoom(); };
    window.addEventListener('resize', applyZoom);

    let quickCounter = 1;
    document.getElementById('btn-add-node').onclick = () => {
      const id = 'svc' + quickCounter++;
      editor.value = editor.value.trimEnd() + '\\nnode ' + id + ' "New Service" sub="Worker" icon=server color=cyan\\n';
      renderNow();
    };
    document.getElementById('btn-add-edge').onclick = () => {
      editor.value = editor.value.trimEnd() + '\\nnodeA -> nodeB "request" flow=packet color=violet\\n';
      renderNow();
    };
    document.getElementById('btn-add-group').onclick = () => {
      editor.value = editor.value.trimEnd() + '\\ngroup cluster1 "Cluster" color=emerald\\n';
      renderNow();
    };
    const btnIcons = document.getElementById('btn-icons');
    function setIconDrawer(open) {
      const hadFocus = iconDrawer.contains(document.activeElement);
      iconDrawer.classList.toggle('open', open);
      btnIcons.setAttribute('aria-expanded', String(open));
      // The drawer sits far from its trigger in tab order, so move focus in and back out.
      if (open) document.getElementById('btn-close-icons').focus();
      else if (hadFocus) btnIcons.focus();
    }
    btnIcons.onclick = () => setIconDrawer(!iconDrawer.classList.contains('open'));
    document.getElementById('btn-close-icons').onclick = () => setIconDrawer(false);

    document.getElementById('btn-share').onclick = () => {
      const encoded = btoa(unescape(encodeURIComponent(editor.value)));
      const url = window.location.origin + window.location.pathname + '#wp=' + encoded;
      window.history.replaceState(null, '', '#wp=' + encoded);
      copyText(url, 'Shareable URL copied to clipboard!', 'Could not copy. The shareable URL is in the address bar.');
    };

    document.getElementById('btn-export-svg').onclick = () => {
      if (!currentSvg) return;
      const blob = new Blob([currentSvg], { type: 'image/svg+xml;charset=utf-8' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'architecture.svg';
      a.click();
      URL.revokeObjectURL(a.href);
      if (currentSvgPaused) {
        showToast('Downloaded a PAUSED, non-animated architecture.svg. Press Play and download again for animation.', 'warn');
      } else {
        showToast('Your SVG is ready', 'share');
      }
    };

    function buildEditUrl() {
      const encoded = btoa(unescape(encodeURIComponent(editor.value)));
      return 'https://rynia.github.io/wirepulse/#wp=' + encoded;
    }

    function getPictureSnippet() {
      const editUrl = buildEditUrl();
      return [
        '<a href="' + editUrl + '">',
        '  <picture>',
        '    <source media="(prefers-color-scheme: dark)" srcset="./docs/architecture-dark.svg" />',
        '    <source media="(prefers-color-scheme: light)" srcset="./docs/architecture-light.svg" />',
        '    <img alt="Architecture Diagram" src="./docs/architecture.svg" />',
        '  </picture>',
        '</a>',
        '[Edit this diagram in wirepulse](' + editUrl + ')',
      ].join('\\n');
    }

    function getMarkdownSnippet() {
      const editUrl = buildEditUrl();
      return '[![Architecture](./docs/architecture.svg)](' + editUrl + ')\\n[Edit this diagram in wirepulse](' + editUrl + ')';
    }

    const copyMenuBtn = document.getElementById('btn-copy-md');
    const copyMenuItems = document.getElementById('copy-menu-items');

    // Right-align under the button, clamped to the viewport.
    function placeCopyMenu() {
      if (!copyMenuItems.classList.contains('open')) return;
      const anchor = copyMenuBtn.getBoundingClientRect();
      const width = copyMenuItems.offsetWidth;
      const maxLeft = document.documentElement.clientWidth - width - 8;
      copyMenuItems.style.left = Math.max(8, Math.min(anchor.right - width, maxLeft)) + 'px';
      copyMenuItems.style.top = (anchor.bottom + 6) + 'px';
    }

    function setCopyMenu(open) {
      // Closing with focus inside would drop focus to <body>; hand it back to the trigger.
      if (!open && copyMenuItems.contains(document.activeElement)) copyMenuBtn.focus();
      copyMenuItems.classList.toggle('open', open);
      copyMenuBtn.setAttribute('aria-expanded', String(open));
      placeCopyMenu();
    }

    function copySnippet(text, toastMsg) {
      setCopyMenu(false);
      return copyText(text, toastMsg, 'Could not copy to clipboard. Check the browser clipboard permission.', 'share');
    }

    copyMenuBtn.onclick = () => setCopyMenu(!copyMenuItems.classList.contains('open'));
    document.addEventListener('click', (e) => {
      if (!copyMenuBtn.contains(e.target) && !copyMenuItems.contains(e.target)) setCopyMenu(false);
    });
    window.addEventListener('resize', placeCopyMenu);
    document.querySelector('.copy-menu').addEventListener('focusout', (e) => {
      if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setCopyMenu(false);
    });
    document.getElementById('btn-copy-md-picture').onclick = () =>
      copySnippet(getPictureSnippet(), 'Copied <picture> snippet');
    document.getElementById('btn-copy-md-markdown').onclick = () =>
      copySnippet(getMarkdownSnippet(), 'Copied Markdown snippet');

    document.getElementById('btn-export-png').onclick = async () => {
      if (!currentSvg) return;
      const svgEl = svgContainer.querySelector('svg');
      const w = Number(svgEl?.getAttribute('width') || 900);
      const h = Number(svgEl?.getAttribute('height') || 450);
      const scale = 2;
      const canvas = document.createElement('canvas');
      canvas.width = w * scale;
      canvas.height = h * scale;
      const ctx = canvas.getContext('2d');
      const img = new Image();
      const blob = new Blob([svgEl.outerHTML], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      img.onload = () => {
        ctx.scale(scale, scale);
        ctx.drawImage(img, 0, 0, w, h);
        URL.revokeObjectURL(url);
        const a = document.createElement('a');
        a.href = canvas.toDataURL('image/png');
        a.download = 'architecture-2x.png';
        a.click();
        showToast('Exported 2x Retina PNG!');
      };
      img.src = url;
    };

    document.getElementById('btn-export-webm').onclick = async () => {
      const svgEl = svgContainer.querySelector('svg');
      if (!svgEl || typeof MediaRecorder === 'undefined') {
        showToast('WebM recording is not supported in this browser.');
        return;
      }
      showToast('Recording 3.5s animated WebM…');
      const w = Number(svgEl.getAttribute('width') || 900);
      const h = Number(svgEl.getAttribute('height') || 450);
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      const stream = canvas.captureStream(30);
      const recorder = new MediaRecorder(stream, { mimeType: 'video/webm' });
      const chunks = [];
      recorder.ondataavailable = (e) => { if (e.data.size > 0) chunks.push(e.data); };
      recorder.onstop = () => {
        const outBlob = new Blob(chunks, { type: 'video/webm' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(outBlob);
        a.download = 'architecture.webm';
        a.click();
        URL.revokeObjectURL(a.href);
        showToast('Exported animated architecture.webm!');
      };

      const blob = new Blob([svgEl.outerHTML], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = () => {
        recorder.start();
        const start = performance.now();
        function frame(now) {
          ctx.clearRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          if (now - start < 3500) {
            requestAnimationFrame(frame);
          } else {
            recorder.stop();
            URL.revokeObjectURL(url);
          }
        }
        requestAnimationFrame(frame);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        showToast('WebM export failed: the diagram could not be rasterized.', 'error');
      };
      img.src = url;
    };

    async function saveToDisk() {
      if (!BOOT.canSaveToDisk) return;
      const res = await fetch('/api/save', {
        method: 'POST',
        headers: apiHeaders(),
        body: JSON.stringify({ source: editor.value, svg: currentSvg }),
      });
      if (res.ok) {
        if (currentSvgPaused) {
          showToast('Saved ' + (BOOT.fileName || 'file') + '. Preview is PAUSED: any SVG written with it is non-animated.', 'warn');
        } else {
          showToast('Saved ' + (BOOT.fileName || 'file') + ' to disk!');
        }
      } else {
        showToast('Failed to save file.');
      }
    }
    btnSave.addEventListener('click', saveToDisk);
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        // Open <dialog>s close themselves.
        setCopyMenu(false);
        if (iconDrawer.classList.contains('open')) setIconDrawer(false);
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && document.activeElement === editor) {
        e.preventDefault();
        clearTimeout(renderTimer);
        renderNow();
        showToast('Rendered');
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (BOOT.canSaveToDisk) saveToDisk();
        else document.getElementById('btn-export-svg').click();
      }
    });

    async function loadFromSvgQueryParam() {
      const params = new URLSearchParams(window.location.search);
      const svgUrl = params.get('svg');
      if (!svgUrl) return;
      try {
        const parsed = new URL(svgUrl);
        const allowlist = new Set(['raw.githubusercontent.com', 'gist.githubusercontent.com']);
        if (parsed.protocol !== 'https:' || !allowlist.has(parsed.hostname)) {
          showToast('Blocked ?svg= host (only raw/gist.githubusercontent.com allowed)');
          return;
        }
        const res = await fetch(parsed.toString());
        if (!res.ok) {
          showToast('Could not fetch SVG source (' + res.status + ')');
          return;
        }
        const text = await res.text();
        // Extract embedded .wp source comment only — never inject raw SVG DOM
        const match = text.match(/<!--\\s*wirepulse:source:base64\\s+([A-Za-z0-9+/=]+)\\s*-->/);
        if (!match || !match[1]) {
          showToast('No embedded wirepulse source found in that SVG');
          return;
        }
        const binary = atob(match[1]);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
        const decoded = new TextDecoder().decode(bytes);
        if (decoded) {
          editor.value = decoded;
          themeSelect.value = '';
          showToast('Loaded diagram source from ?svg= URL!');
          renderNow();
        }
      } catch {
        showToast('Failed to load ?svg= diagram source');
      }
    }

    renderNow();
    loadFromSvgQueryParam();
  </script>
</body>
</html>`;
}
