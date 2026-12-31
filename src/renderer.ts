import { getIconMarkup } from "./icons.js";
import { layoutDiagram } from "./layout.js";
import { isMotionEnabled, planMotion, type MotionOverlay, type MotionPlan } from "./motion/index.js";
import { measureNode } from "./text-metrics.js";
import { ACCENT_NAMES, buildThemeCss } from "./themes.js";
import type {
  DiagramSpec,
  FlowSpeed,
  LayoutEdge,
  LayoutGroup,
  LayoutNode,
  RenderOptions,
} from "./types.js";

function escXml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function speedToSeconds(speed: FlowSpeed, multiplier = 1): number {
  const base = speed === "fast" ? 1.5 : speed === "slow" ? 3.8 : 2.5;
  return Number((base / Math.max(0.25, Math.min(4, multiplier))).toFixed(2));
}

function legacyWidth(text: string, charPx: number): number {
  return Math.ceil(text.length * charPx);
}

/**
 * Compile a DiagramSpec into a self-contained, zero-JS, GitHub-README-safe
 * animated SVG string.
 */
export function renderSvg(spec: DiagramSpec, options: RenderOptions = {}): string {
  const layout = layoutDiagram(spec);
  const sequence = spec.mode === "sequence";
  const theme = options.theme ?? spec.theme ?? "auto";
  const speedMul = options.speedMultiplier ?? 1;
  const paused = Boolean(options.paused);
  const showGrid = options.showGrid !== false;
  const includeWatermark = options.includeWatermark !== false;

  const animPlayState = paused ? "paused" : "running";
  // Without `motion:`, a global `flow:` or a `flow=comet` edge, output stays what it was before the motion engine.
  const motion = isMotionEnabled(spec) ? planMotion(spec, speedMul) : undefined;

  // Build arrow markers for every accent color
  const markerDefs = ACCENT_NAMES.map(
    (col) => `
    <marker id="wp-arrow-${col}" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
      <path d="M 1 1.5 L 9 5 L 1 8.5 z" fill="var(--wp-${col})" />
    </marker>`
  ).join("");

  // Soft neon glow filter for moving packets and active LEDs
  const defs = `
  <defs>
    <pattern id="wp-grid-pattern" width="24" height="24" patternUnits="userSpaceOnUse">
      <circle cx="1.5" cy="1.5" r="1.1" fill="var(--wp-grid)" />
    </pattern>
    <filter id="wp-card-shadow" x="-10%" y="-12%" width="120%" height="130%">
      <feDropShadow dx="0" dy="6" stdDeviation="7" flood-color="var(--wp-shadow)" flood-opacity="1" />
    </filter>
${motion ? "" : `    <filter id="wp-glow" x="-60%" y="-60%" width="220%" height="220%">
      <feGaussianBlur stdDeviation="2.6" result="blur" />
      <feMerge>
        <feMergeNode in="blur" />
        <feMergeNode in="SourceGraphic" />
      </feMerge>
    </filter>
`}    ${markerDefs}
  </defs>`;

  const styleBlock = `
  <style>
    ${buildThemeCss(theme)}

    .wp-root {
      font-family: var(--wp-font);
    }
    .wp-title {
      font-size: 18px;
      font-weight: 700;
      fill: var(--wp-text);
      letter-spacing: -0.02em;
    }
    .wp-subtitle {
      font-size: 12.5px;
      font-weight: 400;
      fill: var(--wp-sub);
    }
    .wp-group-rect {
      fill: var(--wp-group-bg);
      stroke-width: 1.25;
      stroke-dasharray: 5 5;
    }
    .wp-group-label {
      font-size: 10.5px;
      font-weight: 700;
      letter-spacing: 0.08em;
      text-transform: uppercase;
    }
    .wp-node-card {
      fill: var(--wp-card);
      stroke: var(--wp-border);
      stroke-width: 1.25;
      filter: url(#wp-card-shadow);
    }
    .wp-node-title {
      font-size: 13.5px;
      font-weight: 650;
      fill: var(--wp-text);
      letter-spacing: -0.01em;
    }
    .wp-node-sub {
      font-size: 11px;
      font-weight: 400;
      fill: var(--wp-sub);
    }
    .wp-node-badge-text {
      font-family: var(--wp-mono);
      font-size: 9.5px;
      font-weight: 600;
    }
    .wp-edge-base {
      fill: none;
      stroke: var(--wp-edge);
      stroke-width: 1.75;
      stroke-linecap: round;
      opacity: 0.65;
    }
${motion ? "" : `    .wp-edge-flow {
      fill: none;
      stroke-width: 2;
      stroke-linecap: round;
      animation-play-state: ${animPlayState};
    }
    .wp-edge-dash {
      stroke-dasharray: 7 7;
      animation-name: wp-dash-move;
      animation-timing-function: linear;
      animation-iteration-count: infinite;
    }
    .wp-edge-pulse {
      stroke-dasharray: 28 180;
      stroke-width: 2.6;
      opacity: 0.92;
      animation-name: wp-pulse-travel;
      animation-timing-function: linear;
      animation-iteration-count: infinite;
    }
`}    .wp-edge-label-bg {
      fill: var(--wp-label-bg);
      stroke: var(--wp-label-border);
      stroke-width: 1;
    }
    .wp-edge-label-text {
      font-family: var(--wp-mono);
      font-size: 10px;
      font-weight: 500;
      fill: var(--wp-sub);
    }
${motion ? "" : `    .wp-led-ring {
      transform-box: fill-box;
      transform-origin: center;
      animation: wp-ping 2.2s cubic-bezier(0, 0, 0.2, 1) infinite;
      animation-play-state: ${animPlayState};
    }
    .wp-live-dot {
      animation: wp-breathe 2s ease-in-out infinite;
      animation-play-state: ${animPlayState};
    }
`}    .wp-watermark {
      font-family: var(--wp-mono);
      font-size: 10px;
      fill: var(--wp-muted);
      opacity: 0.7;
    }
${motion ? buildMotionCss(motion, animPlayState) : `
    @keyframes wp-dash-move {
      from { stroke-dashoffset: 28; }
      to { stroke-dashoffset: 0; }
    }
    @keyframes wp-pulse-travel {
      from { stroke-dashoffset: 208; }
      to { stroke-dashoffset: 0; }
    }
    @keyframes wp-ping {
      0% { transform: scale(1); opacity: 0.75; }
      75%, 100% { transform: scale(2.4); opacity: 0; }
    }
    @keyframes wp-breathe {
      0%, 100% { opacity: 1; }
      50% { opacity: 0.38; }
    }

    @media (prefers-reduced-motion: reduce) {
      .wp-edge-flow, .wp-led-ring, .wp-live-dot {
        animation: none !important;
      }
    }${sequence ? `
    @media (prefers-reduced-motion: reduce) {
      .wp-sequence-packets { display: none; }
    }` : ""}`}
  </style>`;

  // Header
  const headerMarkup = renderHeader(spec, layout.width);

  // Groups
  const groupsMarkup = layout.groups.map(renderGroup).join("\n");
  const lifelinesMarkup = layout.lifelines?.map(line =>
    `  <line class="wp-lifeline" data-actor-id="${escXml(line.actorId)}" x1="${line.x}" y1="${line.startY}" x2="${line.x}" y2="${line.endY}" stroke="var(--wp-edge)" stroke-width="1.5" stroke-dasharray="5 6" stroke-opacity="0.75" aria-hidden="true" />`
  ).join("\n") ?? "";

  // Edges (drawn below nodes)
  const edgeIndex = new Map(spec.edges.map((edge, index) => [edge, index]));
  const edgesMarkup = layout.edges
    .map((le, idx) =>
      motion
        ? renderMotionEdge(le, idx, motion.overlays.get(edgeIndex.get(le.edge)!) ?? [])
        : renderEdge(le, idx, spec.speed, speedMul, paused, sequence)
    )
    .join("\n");

  // Nodes
  const nodesMarkup = layout.nodes.map((ln) => renderNode(ln, !motion)).join("\n");

  // Subtle footer watermark
  const watermarkMarkup = includeWatermark
    ? `<text x="${layout.width - 18}" y="${layout.height - 14}" text-anchor="end" class="wp-watermark">wirepulse</text>`
    : "";

  const ariaLabel = escXml(spec.title || (sequence ? "Animated Sequence Diagram" : "Animated Architecture Diagram"));

  // Grid pitch for the Studio's drag-to-move
  const stepAttrs =
    (layout.stepX ? ` data-wp-step-x="${layout.stepX}"` : "") +
    (layout.stepY ? ` data-wp-step-y="${layout.stepY}"` : "");
  const modeAttr = sequence ? ` data-wp-mode="sequence"` : "";

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${layout.width} ${layout.height}" width="${layout.width}" height="${layout.height}" role="img" aria-label="${ariaLabel}" class="wp-root"${stepAttrs}${modeAttr}>`,
    `  <title>${ariaLabel}</title>`,
    defs,
    styleBlock,
    `  <!-- Background -->`,
    `  <rect x="0.75" y="0.75" width="${layout.width - 1.5}" height="${layout.height - 1.5}" rx="16" fill="var(--wp-bg)" stroke="var(--wp-border)" stroke-width="1.25" />`,
    showGrid
      ? `  <rect x="1" y="1" width="${layout.width - 2}" height="${layout.height - 2}" rx="16" fill="url(#wp-grid-pattern)" />`
      : "",
    headerMarkup,
    `  <!-- Groups -->`,
    groupsMarkup,
    lifelinesMarkup,
    `  <!-- Edges & Animated Packets -->`,
    edgesMarkup,
    `  <!-- Nodes -->`,
    nodesMarkup,
    watermarkMarkup,
    `</svg>`,
  ]
    .filter(Boolean)
    .join("\n");
}

function renderHeader(spec: DiagramSpec, width: number): string {
  if (!spec.title && !spec.subtitle) return "";
  const titleY = spec.subtitle ? 38 : 44;

  return `  <!-- Header -->
  <g class="wp-header">
    ${spec.title ? `<text x="28" y="${titleY}" class="wp-title">${escXml(spec.title)}</text>` : ""}
    ${spec.subtitle ? `<text x="28" y="57" class="wp-subtitle">${escXml(spec.subtitle)}</text>` : ""}
    <g transform="translate(${width - 96}, 24)">
      <rect x="0" y="0" width="68" height="22" rx="11" fill="var(--wp-emerald-soft)" stroke="var(--wp-emerald)" stroke-width="0.9" stroke-opacity="0.5" />
      <circle cx="14" cy="11" r="3.5" fill="var(--wp-emerald)" class="wp-live-dot" />
      <text x="24" y="14.5" font-family="var(--wp-mono)" font-size="9.5" font-weight="700" fill="var(--wp-emerald-text)" letter-spacing="0.06em">LIVE</text>
    </g>
    <line x1="24" y1="72" x2="${width - 24}" y2="72" stroke="var(--wp-border)" stroke-width="1" opacity="0.8" />
  </g>`;
}

function renderGroup(lg: LayoutGroup): string {
  const col = lg.group.color;
  const labelW = Math.max(64, legacyWidth(lg.group.label, 7.2) + 20);
  return `  <g class="wp-group" data-group-id="${escXml(lg.group.id)}">
    <rect x="${lg.x}" y="${lg.y}" width="${lg.width}" height="${lg.height}" rx="14" class="wp-group-rect" stroke="var(--wp-${col})" stroke-opacity="0.42" />
    <rect x="${lg.x + 14}" y="${lg.y - 10}" width="${labelW}" height="20" rx="6" fill="var(--wp-bg)" stroke="var(--wp-${col})" stroke-width="1" stroke-opacity="0.5" />
    <text x="${lg.x + 14 + labelW / 2}" y="${lg.y + 3.5}" text-anchor="middle" class="wp-group-label" fill="var(--wp-${col}-text)">${escXml(lg.group.label)}</text>
  </g>`;
}

function renderEdge(
  le: LayoutEdge,
  index: number,
  defaultSpeed: FlowSpeed,
  speedMul: number,
  paused: boolean,
  sequence = false
): string {
  const { edge, pathD, reversePathD, color } = le;
  const dur = speedToSeconds(edge.speed ?? defaultSpeed, speedMul);
  const pathId = `wp-path-${index}`;
  const revPathId = `wp-rpath-${index}`;
  const packetClass = sequence ? ' class="wp-sequence-packets"' : "";

  const markerEnd = `marker-end="url(#wp-arrow-${color})"`;
  const markerStart = edge.bidir ? `marker-start="url(#wp-arrow-${color})"` : "";

  const layers: string[] = [
    `  <g class="wp-edge" data-edge-id="${escXml(edge.id)}">`,
    `    <path id="${pathId}" d="${pathD}" class="wp-edge-base" ${markerEnd} ${markerStart} />`,
  ];

  if (edge.flow === "dash") {
    layers.push(
      `    <path d="${pathD}" class="wp-edge-flow wp-edge-dash" stroke="var(--wp-${color})" style="animation-duration:${(dur * 0.65).toFixed(2)}s" opacity="0.88" />`
    );
  } else if (edge.flow === "pulse") {
    layers.push(
      `    <path d="${pathD}" class="wp-edge-flow wp-edge-pulse" stroke="var(--wp-${color})" filter="url(#wp-glow)" style="animation-duration:${dur}s" />`
    );
  } else if (edge.flow === "solid") {
    layers.push(
      `    <path d="${pathD}" fill="none" stroke="var(--wp-${color})" stroke-width="2" opacity="0.85" ${markerEnd} ${markerStart} />`
    );
  }

  // Animated glowing packets (default for `packet` flow, also subtle accent for `dash` when bidir)
  if (edge.flow === "packet") {
    // Subtle colored overlay line so frame-0 & reduced-motion look vibrant
    layers.push(
      `    <path d="${pathD}" fill="none" stroke="var(--wp-${color})" stroke-width="1.6" opacity="0.42" />`
    );

    if (!paused) {
      const packetCount = edge.packets ?? 1;
      for (let p = 0; p < packetCount; p++) {
        const beginOffset = ((dur / packetCount) * p + (index % 4) * 0.22).toFixed(2);
        layers.push(
          `    <g${packetClass} filter="url(#wp-glow)">`,
          `      <circle r="4.2" fill="var(--wp-${color})">`,
          `        <animateMotion dur="${dur}s" begin="-${beginOffset}s" repeatCount="indefinite" path="${pathD}" />`,
          `      </circle>`,
          `      <circle r="1.9" fill="#ffffff" opacity="0.9">`,
          `        <animateMotion dur="${dur}s" begin="-${beginOffset}s" repeatCount="indefinite" path="${pathD}" />`,
          `      </circle>`,
          `    </g>`
        );
      }

      if (edge.bidir) {
        const revBegin = (dur * 0.5).toFixed(2);
        layers.push(
          `    <path id="${revPathId}" d="${reversePathD}" fill="none" stroke="none" />`,
          `    <g${packetClass} filter="url(#wp-glow)">`,
          `      <circle r="3.4" fill="var(--wp-${color})" opacity="0.85">`,
          `        <animateMotion dur="${(dur * 1.15).toFixed(2)}s" begin="-${revBegin}s" repeatCount="indefinite" path="${reversePathD}" />`,
          `      </circle>`,
          `    </g>`
        );
      }
    }
  }

  layers.push(...renderEdgeLabel(le), `  </g>`);
  return layers.join("\n");
}

function renderEdgeLabel({ edge, labelX, labelY, labelWidth }: LayoutEdge): string[] {
  if (!edge.label) return [];
  const labelW = labelWidth ?? Math.max(44, legacyWidth(edge.label, 6.4) + 16);
  const labelH = 20;
  return [
    `    <rect x="${Math.round(labelX - labelW / 2)}" y="${Math.round(labelY - labelH / 2)}" width="${labelW}" height="${labelH}" rx="6" class="wp-edge-label-bg" />`,
    `    <text x="${labelX}" y="${labelY + 3.5}" text-anchor="middle" class="wp-edge-label-text">${escXml(edge.label)}</text>`,
  ];
}

/**
 * Edge under the motion engine: a static base that is complete on its own, plus overlays
 * that only show while they move. Frame 0, reduced motion and static fallbacks therefore
 * all show every edge.
 */
function renderMotionEdge(le: LayoutEdge, index: number, overlays: readonly MotionOverlay[]): string {
  const { edge, pathD, reversePathD, color } = le;
  const markers =
    `marker-end="url(#wp-arrow-${color})"` + (edge.bidir ? ` marker-start="url(#wp-arrow-${color})"` : "");
  const [tintWidth, tintOpacity] = edge.flow === "solid" ? [2, 0.85] : [1.6, 0.42];
  const moving = overlays.map(
    ({ className, direction }) =>
      `    <path d="${direction === 1 ? pathD : reversePathD}" pathLength="100" class="${className}" stroke="var(--wp-${color})" />`
  );
  const label = renderEdgeLabel(le);
  return [
    `  <g class="wp-edge" data-edge-id="${escXml(edge.id)}">`,
    `    <path id="wp-path-${index}" d="${pathD}" class="wp-edge-base" ${markers} />`,
    `    <path d="${pathD}" fill="none" stroke="var(--wp-${color})" stroke-width="${tintWidth}" opacity="${tintOpacity}" />`,
    // A comet crosses its label: behind it, it would vanish for half of a short edge.
    ...(edge.flow === "comet" ? [...label, ...moving] : [...moving, ...label]),
    `  </g>`,
  ].join("\n");
}

/**
 * Motion rules for the diagram's one `<style>` block. Nothing animates outside the
 * `no-preference` query, and nothing at all when the plan fell back to static.
 */
function buildMotionCss({ css, fallback }: MotionPlan, playState: string): string {
  if (fallback) return "";
  return `
${css}
.wp-led-ring{transform-box:fill-box;transform-origin:center}
@keyframes wp-ping{0%{transform:scale(1);opacity:0.75}75%,100%{transform:scale(2.4);opacity:0}}
@keyframes wp-breathe{0%,100%{opacity:1}50%{opacity:0.38}}
@media (prefers-reduced-motion: no-preference){
.wp-led-ring{animation:wp-ping 2.2s cubic-bezier(0,0,0.2,1) infinite}
.wp-live-dot{animation:wp-breathe 2s ease-in-out infinite}
.wp-m,.wp-led-ring,.wp-live-dot{animation-play-state:${playState}}
}`;
}

function renderNode(ln: LayoutNode, glow: boolean): string {
  const { node, x, y, width, height } = ln;
  const col = node.color;
  const iconSvg = getIconMarkup(node.icon);

  const badgeMarkup = node.badge
    ? (() => {
        const bw = Math.max(38, legacyWidth(node.badge, 6.2) + 14);
        const bx = x + width - bw - 12;
        const by = y - 9;
        return `
    <rect x="${bx}" y="${by}" width="${bw}" height="18" rx="6" fill="var(--wp-bg)" stroke="var(--wp-${col})" stroke-width="0.9" stroke-opacity="0.6" />
    <text x="${bx + bw / 2}" y="${by + 12.2}" text-anchor="middle" class="wp-node-badge-text" fill="var(--wp-${col}-text)">${escXml(node.badge)}</text>`;
      })()
    : "";

  const pulseMarkup = node.pulse
    ? `
    <circle cx="${x + width - 14}" cy="${y + height - 14}" r="3.2" fill="var(--wp-${col})" opacity="0.35" class="wp-led-ring" />
    <circle cx="${x + width - 14}" cy="${y + height - 14}" r="3.2" fill="var(--wp-${col})"${glow ? ' filter="url(#wp-glow)"' : ""} />`
    : "";

  const fallback =
    !ln.titleLines || (node.sublabel && !ln.subLine) ? measureNode(node) : undefined;
  const titleLines = ln.titleLines ?? fallback!.titleLines;
  const subLine = ln.subLine ?? fallback?.subLine;

  const twoLines = titleLines.length > 1;
  const titleOffsets = twoLines ? (subLine ? [34, 51] : [39, 56]) : [subLine ? 34 : 43];
  const titleMarkup = titleLines
    .map(
      (line, i) =>
        `<text x="${x + 64}" y="${y + titleOffsets[i]}" class="wp-node-title">${escXml(line)}</text>`
    )
    .join("\n    ");
  const subY = y + (twoLines ? 69 : 52);
  const iconY = y + Math.floor((height - 42) / 2);

  return `  <g class="wp-node" data-node-id="${escXml(node.id)}" data-col="${ln.col}" data-row="${ln.row}">
    <rect x="${x}" y="${y}" width="${width}" height="${height}" rx="12" class="wp-node-card" />
    <rect x="${x}" y="${y + 12}" width="3.5" height="${height - 24}" rx="1.75" fill="var(--wp-${col})" />
    <rect x="${x + 14}" y="${iconY}" width="40" height="40" rx="10" fill="var(--wp-${col}-soft)" stroke="var(--wp-${col})" stroke-width="1" stroke-opacity="0.38" />
    <g transform="translate(${x + 22}, ${iconY + 8})" fill="none" stroke="var(--wp-${col})" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
      ${iconSvg}
    </g>
    ${titleMarkup}
    ${subLine ? `<text x="${x + 64}" y="${subY}" class="wp-node-sub">${escXml(subLine)}</text>` : ""}
    ${badgeMarkup}
    ${pulseMarkup}
  </g>`;
}
