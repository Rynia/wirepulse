import { ICON_NAMES } from "./icons.js";
import { TEMPLATES } from "./templates.js";
import { THEME_NAMES } from "./themes.js";

export interface StudioHtmlOptions {
  initialSource: string;
  fileName?: string;
  canSaveToDisk: boolean;
  version: string;
}

function safeJsonForScript(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c").replace(/>/g, "\\u003e");
}

export function buildStudioHtml(opts: StudioHtmlOptions): string {
  const bootstrap = safeJsonForScript({
    initialSource: opts.initialSource,
    fileName: opts.fileName ?? null,
    canSaveToDisk: opts.canSaveToDisk,
    version: opts.version,
    templates: TEMPLATES,
    themes: THEME_NAMES,
    icons: ICON_NAMES,
  });

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>wirepulse studio — Animated Architecture SVGs for GitHub READMEs</title>
  <style>
    :root {
      --bg: #090c14;
      --panel: #0f1422;
      --panel-2: #151c2e;
      --border: #232d45;
      --text: #e2e8f0;
      --muted: #94a3b8;
      --accent: #22d3ee;
      --accent-soft: rgba(34, 211, 238, 0.14);
      --emerald: #34d399;
      --rose: #fb7185;
      --amber: #fbbf24;
      --mono: ui-monospace, SFMono-Regular, 'SF Mono', Menlo, Consolas, monospace;
      --sans: -apple-system, BlinkMacSystemFont, 'Segoe UI', Inter, Roboto, sans-serif;
    }

    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body { height: 100%; background: var(--bg); color: var(--text); font-family: var(--sans); overflow: hidden; }

    .app {
      display: grid;
      grid-template-rows: 54px 1fr 32px;
      height: 100vh;
    }

    /* Top Bar */
    .topbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 0 16px;
      background: var(--panel);
      border-bottom: 1px solid var(--border);
      gap: 12px;
      z-index: 20;
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 9px;
      font-weight: 700;
      font-size: 15px;
      letter-spacing: -0.02em;
      white-space: nowrap;
    }
    .brand-dot {
      width: 9px;
      height: 9px;
      border-radius: 50%;
      background: var(--accent);
      box-shadow: 0 0 10px var(--accent);
      animation: pulseDot 2s ease-in-out infinite;
    }
    @keyframes pulseDot {
      0%, 100% { opacity: 1; transform: scale(1); }
      50% { opacity: 0.45; transform: scale(0.85); }
    }
    .brand-tag {
      font-family: var(--mono);
      font-size: 10px;
      color: var(--accent);
      background: var(--accent-soft);
      border: 1px solid rgba(34, 211, 238, 0.3);
      padding: 2px 6px;
      border-radius: 5px;
    }

    .toolbar-group {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: nowrap;
    }

    select, button {
      font-family: var(--sans);
      font-size: 12.5px;
      color: var(--text);
      background: var(--panel-2);
      border: 1px solid var(--border);
      border-radius: 7px;
      padding: 6px 10px;
      cursor: pointer;
      transition: border-color 0.15s, background 0.15s, transform 0.1s;
      white-space: nowrap;
    }
    select:hover, button:hover {
      border-color: #3b4b70;
      background: #1b243a;
    }
    button:active { transform: translateY(0.5px); }
    button.primary {
      background: linear-gradient(135deg, #0891b2, #2563eb);
      border-color: #38bdf8;
      color: #ffffff;
      font-weight: 600;
    }
    button.primary:hover {
      background: linear-gradient(135deg, #06b6d4, #3b82f6);
    }
    button.active {
      border-color: var(--accent);
      color: var(--accent);
      background: var(--accent-soft);
    }

    /* Main Split Workspace */
    .workspace {
      display: grid;
      grid-template-columns: 430px 1fr;
      min-height: 0;
      overflow: hidden;
    }

    /* Left Editor Pane */
    .editor-pane {
      display: flex;
      flex-direction: column;
      background: var(--panel);
      border-right: 1px solid var(--border);
      min-height: 0;
    }
    .pane-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 8px 12px;
      border-bottom: 1px solid var(--border);
      font-size: 11.5px;
      color: var(--muted);
      gap: 8px;
    }
    .quick-bar {
      display: flex;
      gap: 6px;
      flex-wrap: wrap;
    }
    .quick-btn {
      font-family: var(--mono);
      font-size: 11px;
      padding: 3px 8px;
      border-radius: 5px;
      background: #131a2c;
      color: #cbd5e1;
    }

    textarea#dsl-editor {
      flex: 1;
      width: 100%;
      resize: none;
      border: none;
      outline: none;
      padding: 14px;
      background: #0b0f1a;
      color: #e2e8f0;
      font-family: var(--mono);
      font-size: 12.5px;
      line-height: 1.62;
      tab-size: 2;
      white-space: pre;
      overflow: auto;
    }

    .errors-panel {
      max-height: 110px;
      overflow-y: auto;
      background: rgba(251, 113, 133, 0.10);
      border-top: 1px solid rgba(251, 113, 133, 0.35);
      padding: 8px 12px;
      font-family: var(--mono);
      font-size: 11.5px;
      color: #fda4af;
      display: none;
    }
    .errors-panel.visible { display: block; }

    /* Right Preview Canvas Pane */
    .preview-pane {
      display: flex;
      flex-direction: column;
      min-height: 0;
      background: #070a12;
      position: relative;
    }
    .preview-controls {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 8px 14px;
      background: var(--panel);
      border-bottom: 1px solid var(--border);
      gap: 10px;
      flex-wrap: wrap;
    }

    .canvas-stage {
      flex: 1;
      overflow: auto;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 28px;
      transition: background 0.2s ease;
      background: #0d1117;
    }
    .canvas-stage.gh-light {
      background: #ffffff;
    }

    .readme-card {
      border-radius: 12px;
      padding: 16px;
      transition: background 0.2s, border-color 0.2s;
      border: 1px solid #30363d;
      background: #0d1117;
      max-width: 100%;
    }
    .canvas-stage.gh-light .readme-card {
      border-color: #d0d7de;
      background: #ffffff;
    }
    .readme-label {
      font-family: var(--mono);
      font-size: 11px;
      color: #8b949e;
      margin-bottom: 10px;
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
    .canvas-stage.gh-light .readme-label { color: #57606a; }

    #svg-container {
      transform-origin: center center;
      transition: transform 0.15s ease;
      user-select: none;
    }
    #svg-container svg {
      display: block;
      max-width: 100%;
      height: auto;
    }
    #svg-container g.wp-node {
      cursor: grab;
    }
    #svg-container g.wp-node:active {
      cursor: grabbing;
    }
    #svg-container g.wp-node:hover .wp-node-card {
      stroke: var(--accent);
      stroke-width: 1.75;
    }

    /* Icon Reference Drawer */
    .icon-drawer {
      display: none;
      position: absolute;
      top: 48px;
      left: 14px;
      right: 14px;
      max-height: 220px;
      overflow-y: auto;
      background: var(--panel);
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 12px;
      z-index: 30;
      box-shadow: 0 18px 40px rgba(0,0,0,0.6);
    }
    .icon-drawer.open { display: block; }
    .icon-grid {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      margin-top: 8px;
    }
    .icon-chip {
      font-family: var(--mono);
      font-size: 11px;
      padding: 4px 8px;
      background: var(--panel-2);
      border: 1px solid var(--border);
      border-radius: 6px;
      cursor: pointer;
    }
    .icon-chip:hover { border-color: var(--accent); color: var(--accent); }

    /* Status Bar */
    .statusbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 0 14px;
      background: var(--panel);
      border-top: 1px solid var(--border);
      font-family: var(--mono);
      font-size: 11px;
      color: var(--muted);
    }
    .status-items { display: flex; align-items: center; gap: 14px; }
    .badge-ok { color: var(--emerald); }
    .badge-err { color: var(--rose); }

    /* Toast */
    .toast {
      position: fixed;
      bottom: 44px;
      right: 20px;
      background: #111827;
      border: 1px solid var(--accent);
      color: #f8fafc;
      padding: 10px 14px;
      border-radius: 8px;
      font-size: 12.5px;
      box-shadow: 0 12px 30px rgba(0,0,0,0.5);
      opacity: 0;
      pointer-events: none;
      transform: translateY(8px);
      transition: opacity 0.2s, transform 0.2s;
      z-index: 100;
    }
    .toast.show { opacity: 1; transform: translateY(0); }

    @media (max-width: 960px) {
      .workspace { grid-template-columns: 1fr; grid-template-rows: 42% 58%; }
      .editor-pane { border-right: none; border-bottom: 1px solid var(--border); }
    }
  </style>
</head>
<body>
  <div class="app">
    <header class="topbar">
      <div class="brand">
        <span class="brand-dot"></span>
        <span>wirepulse</span>
        <span class="brand-tag" id="version-tag">studio</span>
      </div>

      <div class="toolbar-group">
        <select id="template-select" title="Load a starter architecture template"></select>
        <select id="theme-select" title="Override diagram theme"></select>
        <button id="btn-play" title="Pause or resume SVG animations">⏸ Pause</button>
        <select id="speed-select" title="Animation speed multiplier">
          <option value="0.5">0.5x</option>
          <option value="1" selected>1.0x</option>
          <option value="1.5">1.5x</option>
          <option value="2">2.0x</option>
        </select>
      </div>

      <div class="toolbar-group">
        <button id="btn-save" style="display:none;" title="Save to disk (Ctrl+S)">💾 Save</button>
        <button id="btn-copy-md" title="Copy GitHub README Light+Dark Markdown snippet">Copy README</button>
        <button id="btn-export-png" title="Export crisp 2x Retina PNG">PNG</button>
        <button id="btn-export-webm" title="Record 3.5s animated WebM video">WebM</button>
        <button id="btn-export-svg" class="primary" title="Download pure zero-JS animated SVG">⬇ Download SVG</button>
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
            <button class="quick-btn" id="btn-icons">Icons</button>
          </div>
        </div>
        <textarea id="dsl-editor" spellcheck="false" aria-label="Wirepulse Diagram DSL Editor"></textarea>
        <div id="errors-panel" class="errors-panel"></div>
      </section>

      <section class="preview-pane">
        <div class="preview-controls">
          <div class="toolbar-group">
            <button id="btn-gh-dark" class="active">GitHub Dark</button>
            <button id="btn-gh-light">GitHub Light</button>
            <button id="btn-share">Share URL</button>
          </div>
          <div class="toolbar-group">
            <button id="btn-zoom-out">−</button>
            <span id="zoom-label" style="font-family: var(--mono); font-size: 11.5px; color: var(--muted); min-width: 42px; text-align: center;">100%</span>
            <button id="btn-zoom-in">+</button>
            <button id="btn-zoom-reset">Fit</button>
          </div>
        </div>

        <div id="icon-drawer" class="icon-drawer">
          <div style="display:flex; justify-content:space-between; align-items:center;">
            <strong style="font-size:12px;">Built-in Inline Vector Icons (click to copy)</strong>
            <button class="quick-btn" id="btn-close-icons">Close</button>
          </div>
          <div id="icon-grid" class="icon-grid"></div>
        </div>

        <div id="canvas-stage" class="canvas-stage">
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
        <span id="csp-status" class="badge-ok">✔ GitHub CSP Safe (0 scripts)</span>
        <span id="size-status">0.0 KB</span>
        <span id="counts-status">0 nodes · 0 edges</span>
      </div>
      <div>wirepulse · 100% local · zero-JS SVG</div>
    </footer>
  </div>

  <div id="toast" class="toast"></div>

  <script>
    const BOOT = ${bootstrap};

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

    let currentSvg = '';
    let isPaused = false;
    let zoom = 1;
    let renderTimer = null;
    let ghPreviewMode = 'dark';

    document.getElementById('version-tag').textContent = 'v' + BOOT.version;
    if (BOOT.fileName) {
      document.getElementById('editor-filename').textContent = BOOT.fileName;
    }
    if (BOOT.canSaveToDisk) {
      btnSave.style.display = 'inline-block';
    }

    function showToast(msg) {
      toastEl.textContent = msg;
      toastEl.classList.add('show');
      clearTimeout(toastEl._t);
      toastEl._t = setTimeout(() => toastEl.classList.remove('show'), 2600);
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
      chip.onclick = () => {
        navigator.clipboard?.writeText('icon=' + iconName);
        showToast('Copied icon=' + iconName);
      };
      iconGrid.appendChild(chip);
    }

    // Load initial source (or URL hash share if present)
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
        const res = await fetch('/api/render', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const data = await res.json();
        currentSvg = data.svg || '';
        svgContainer.innerHTML = data.previewSvg || currentSvg;
        attachNodeDragHandlers();

        // Update error panel
        if (data.errors && data.errors.length > 0) {
          errorsPanel.innerHTML = data.errors
            .map((e) => 'Line ' + e.line + ': ' + e.message)
            .join('<br/>');
          errorsPanel.classList.add('visible');
        } else {
          errorsPanel.classList.remove('visible');
        }

        // Update status bar
        const val = data.validation;
        if (val && val.githubSafe) {
          cspStatus.textContent = '✔ GitHub CSP Safe (0 scripts)';
          cspStatus.className = 'badge-ok';
        } else {
          cspStatus.textContent = '✖ CSP Issue Detected';
          cspStatus.className = 'badge-err';
        }
        sizeStatus.textContent = ((val?.bytes || currentSvg.length) / 1024).toFixed(1) + ' KB';
        countsStatus.textContent =
          (data.nodeCount || 0) + ' nodes · ' + (data.edgeCount || 0) + ' edges';
      } catch (err) {
        showToast('Render error: ' + err.message);
      }
    }

    function scheduleRender() {
      clearTimeout(renderTimer);
      renderTimer = setTimeout(renderNow, 120);
    }

    // Drag-and-drop node repositioning -> snaps to grid & updates DSL col/row
    function attachNodeDragHandlers() {
      const svgEl = svgContainer.querySelector('svg');
      if (!svgEl) return;
      const nodes = svgEl.querySelectorAll('g.wp-node');

      nodes.forEach((g) => {
        g.addEventListener('pointerdown', (ev) => {
          ev.preventDefault();
          const nodeId = g.getAttribute('data-node-id');
          const origCol = Number(g.getAttribute('data-col') || 0);
          const origRow = Number(g.getAttribute('data-row') || 0);
          const startX = ev.clientX;
          const startY = ev.clientY;
          let dx = 0;
          let dy = 0;

          const onMove = (moveEv) => {
            dx = (moveEv.clientX - startX) / zoom;
            dy = (moveEv.clientY - startY) / zoom;
            g.setAttribute('transform', 'translate(' + Math.round(dx) + ',' + Math.round(dy) + ')');
          };

          const onUp = async () => {
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onUp);
            g.removeAttribute('transform');

            if (Math.abs(dx) < 35 && Math.abs(dy) < 25) return;

            const deltaCol = Math.round(dx / 292);
            const deltaRow = Math.round(dy / 122);
            if (deltaCol === 0 && deltaRow === 0) return;

            const nextCol = Math.max(0, origCol + deltaCol);
            const nextRow = Math.max(0, origRow + deltaRow);

            const resp = await fetch('/api/move-node', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                source: editor.value,
                nodeId,
                col: nextCol,
                row: nextRow,
              }),
            });
            const updated = await resp.json();
            if (updated.source) {
              editor.value = updated.source;
              showToast('Moved "' + nodeId + '" → col=' + nextCol + ' row=' + nextRow);
              renderNow();
            }
          };

          window.addEventListener('pointermove', onMove);
          window.addEventListener('pointerup', onUp);
        });
      });
    }

    // Event listeners
    editor.addEventListener('input', scheduleRender);
    themeSelect.addEventListener('change', renderNow);
    speedSelect.addEventListener('change', renderNow);

    templateSelect.addEventListener('change', () => {
      const tpl = BOOT.templates.find((t) => t.id === templateSelect.value);
      if (tpl) {
        editor.value = tpl.source;
        themeSelect.value = '';
        renderNow();
        showToast('Loaded template: ' + tpl.name);
      }
      templateSelect.value = '';
    });

    btnPlay.addEventListener('click', () => {
      isPaused = !isPaused;
      btnPlay.textContent = isPaused ? '▶ Play' : '⏸ Pause';
      btnPlay.classList.toggle('active', isPaused);
      renderNow();
    });

    btnGhDark.addEventListener('click', () => {
      ghPreviewMode = 'dark';
      canvasStage.classList.remove('gh-light');
      btnGhDark.classList.add('active');
      btnGhLight.classList.remove('active');
      renderNow();
    });

    btnGhLight.addEventListener('click', () => {
      ghPreviewMode = 'light';
      canvasStage.classList.add('gh-light');
      btnGhLight.classList.add('active');
      btnGhDark.classList.remove('active');
      renderNow();
    });

    // Zoom controls
    function applyZoom() {
      svgContainer.style.transform = 'scale(' + zoom.toFixed(2) + ')';
      zoomLabel.textContent = Math.round(zoom * 100) + '%';
    }
    document.getElementById('btn-zoom-in').onclick = () => { zoom = Math.min(2, zoom + 0.15); applyZoom(); };
    document.getElementById('btn-zoom-out').onclick = () => { zoom = Math.max(0.4, zoom - 0.15); applyZoom(); };
    document.getElementById('btn-zoom-reset').onclick = () => { zoom = 1; applyZoom(); };

    // Quick inserts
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
    document.getElementById('btn-icons').onclick = () => iconDrawer.classList.toggle('open');
    document.getElementById('btn-close-icons').onclick = () => iconDrawer.classList.remove('open');

    // Share URL
    document.getElementById('btn-share').onclick = () => {
      const encoded = btoa(unescape(encodeURIComponent(editor.value)));
      const url = window.location.origin + window.location.pathname + '#wp=' + encoded;
      window.history.replaceState(null, '', '#wp=' + encoded);
      navigator.clipboard?.writeText(url);
      showToast('Shareable URL copied to clipboard!');
    };

    // Download pure animated SVG
    document.getElementById('btn-export-svg').onclick = () => {
      if (!currentSvg) return;
      const blob = new Blob([currentSvg], { type: 'image/svg+xml;charset=utf-8' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'architecture.svg';
      a.click();
      URL.revokeObjectURL(a.href);
      showToast('Downloaded pure zero-JS architecture.svg!');
    };

    // Copy GitHub README snippet
    document.getElementById('btn-copy-md').onclick = () => {
      const snippet = [
        '<picture>',
        '  <source media="(prefers-color-scheme: dark)" srcset="./docs/architecture-dark.svg" />',
        '  <source media="(prefers-color-scheme: light)" srcset="./docs/architecture-light.svg" />',
        '  <img alt="Architecture Diagram" src="./docs/architecture.svg" />',
        '</picture>',
      ].join('\\n');
      navigator.clipboard?.writeText(snippet);
      showToast('Copied GitHub README <picture> snippet!');
    };

    // Export 2x Retina PNG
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

    // Export Animated WebM Video (3.5s capture via Canvas + MediaRecorder)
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
      img.src = url;
    };

    // Save to disk (when opened with --file)
    async function saveToDisk() {
      if (!BOOT.canSaveToDisk) return;
      const res = await fetch('/api/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ source: editor.value, svg: currentSvg }),
      });
      if (res.ok) {
        showToast('Saved ' + (BOOT.fileName || 'file') + ' to disk!');
      } else {
        showToast('Failed to save file.');
      }
    }
    btnSave.addEventListener('click', saveToDisk);
    window.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (BOOT.canSaveToDisk) saveToDisk();
        else document.getElementById('btn-export-svg').click();
      }
    });

    // Initial render
    renderNow();
  </script>
</body>
</html>`;
}
