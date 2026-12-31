import type { DiagramSpec } from "../types.js";
import { resolvePresetLayers } from "./layers.js";
import { getMotionPreset } from "./registry.js";
import { buildMotionTimeline, type MotionWindow } from "./timeline.js";
import type { MotionDirection, MotionFlow, MotionLayer, MotionMode, MotionSpeed } from "./types.js";

/** Hard limits that keep a motion SVG cheap to animate. Legacy output is not affected. */
export const MOTION_LIMITS = Object.freeze({
  /** More comet edges than this, and each comet is drawn with one layer instead of three. */
  cometEdges: 64,
  /** More animated edges than this, and the diagram is rendered static. */
  animatedEdges: 128,
  /** Neighbouring cascade stages are merged until at most this many are left. */
  stages: 32,
  /** More motion CSS than this, and the diagram is rendered static. */
  cssBytes: 32 * 1024,
});

/** The parts of a `DiagramSpec` the engine reads. Node positions are deliberately absent. */
export type MotionSpec = Pick<DiagramSpec, "edges" | "speed" | "motion" | "flow" | "mode">;

export interface MotionWarning {
  readonly code: "comet-simplified" | "stages-merged" | "too-many-edges" | "css-too-large";
  readonly message: string;
}

/** One animated `<path>`, to be drawn on top of the edge's static base. */
export interface MotionOverlay {
  readonly className: string;
  /** `-1` is drawn along the reversed path. */
  readonly direction: MotionDirection;
}

export interface MotionPlan {
  readonly mode: MotionMode;
  /** 0 when nothing moves. */
  readonly stages: number;
  /** 0 when nothing moves. */
  readonly loopMs: number;
  /** 0 when nothing moves, including after a fallback to static. */
  readonly animatedEdges: number;
  /** Everything the overlays need, for the diagram's one `<style>` block. Empty when static. */
  readonly css: string;
  /** Overlays per edge, by index into `spec.edges`. */
  readonly overlays: ReadonlyMap<number, readonly MotionOverlay[]>;
  /** True if a limit forced the whole diagram to be static. */
  readonly fallback: boolean;
  readonly warnings: readonly MotionWarning[];
}

/** What the Studio panel and the CLI report about a diagram's motion. */
export interface MotionInfo {
  /** False for diagrams without `motion:`, a global `flow:` or a `flow=comet` edge. */
  readonly enabled: boolean;
  /** True if `motion:` or a global `flow:` is set, so there is a directive to remove. */
  readonly directives: boolean;
  readonly mode: MotionMode;
  readonly flow: MotionFlow;
  readonly speed: MotionSpeed;
  readonly stages: number;
  readonly loopMs: number;
  readonly animatedEdges: number;
  /** Edges whose own `flow=` differs from the global one. */
  readonly overrides: number;
  readonly warnings: readonly MotionWarning[];
}

/** Wider than the static base (1.75), so that motion stays readable without a glow. */
const OVERLAY_STROKE_WIDTH = 2.8;
/** Path units between a resting segment and the path's ends, so that no cap shows. */
const REST_MARGIN = 2;
/** Path units between the packets of a `packets=2..4` edge. */
const PACKET_SPACING = 8;
/** Path units that repeating dashes cover during one cascade stage. */
const CASCADE_MARCH = 30;
/** Share of a stage that repeating dashes spend fading in, and again fading out. */
const FADE = 0.15;

const LITE_COMET: readonly MotionLayer[] = [
  { length: 9, width: OVERLAY_STROKE_WIDTH * 1.25, opacity: 0.9, offset: 9 },
];

function hasMotionDirectives(spec: Pick<MotionSpec, "motion" | "flow">): boolean {
  return spec.motion !== undefined || spec.flow !== undefined;
}

/**
 * Only syntax that is new in v0.8 enables the engine, a single `flow=comet` edge included.
 * Existing diagrams use none of it and must keep their output byte for byte.
 */
export function isMotionEnabled(spec: Pick<MotionSpec, "edges" | "motion" | "flow">): boolean {
  return hasMotionDirectives(spec) || spec.edges.some((edge) => edge.flow === "comet");
}

/**
 * Turns a spec into CSS and overlay classes.
 *
 * Every animation runs on one shared loop, and edges differ only in keyframe percentages.
 * Keyframes are shared by everything with the same timing window and offsets, so their
 * number depends on stages and layers, not on edges. All dash values are unitless, all
 * offsets are positive and count down, and all dash arrays have an even length: Safari
 * before 27 gets the alternatives wrong.
 */
export function planMotion(spec: MotionSpec, speedMultiplier = 1): MotionPlan {
  const { edges, speed } = spec;
  const mode = spec.motion ?? "parallel";
  const animates = (index: number): boolean => edges[index].flow !== "solid";
  const warnings: MotionWarning[] = [];
  const staticPlan = (fallback: boolean): MotionPlan => ({
    mode, stages: 0, loopMs: 0, animatedEdges: 0, css: "", overlays: new Map(), fallback, warnings,
  });

  const animatedEdges = edges.filter((edge) => edge.flow !== "solid").length;
  if (animatedEdges === 0) return staticPlan(false);
  if (animatedEdges > MOTION_LIMITS.animatedEdges) {
    warnings.push({
      code: "too-many-edges",
      message: `${animatedEdges} animated edges exceed the limit of ${MOTION_LIMITS.animatedEdges}; rendered a static SVG. Use flow=solid on less important edges.`,
    });
    return staticPlan(true);
  }

  const cometEdges = edges.filter((edge) => edge.flow === "comet").length;
  const liteComet = cometEdges > MOTION_LIMITS.cometEdges;
  if (liteComet) {
    warnings.push({
      code: "comet-simplified",
      message: `${cometEdges} comet edges exceed the limit of ${MOTION_LIMITS.cometEdges}; comets are drawn with 1 layer instead of 3.`,
    });
  }

  const timelineOptions = { mode, speed, sequential: spec.mode === "sequence", animates };
  const full = buildMotionTimeline(spec, timelineOptions);
  const merge = full.stages.length > MOTION_LIMITS.stages;
  const timeline = merge ? buildMotionTimeline(spec, { ...timelineOptions, maxStages: MOTION_LIMITS.stages }) : full;
  if (merge) {
    warnings.push({
      code: "stages-merged",
      message: `${full.stages.length} cascade stages exceed the limit of ${MOTION_LIMITS.stages}; neighbouring stages were merged into ${timeline.stages.length}.`,
    });
  }

  const layerRules = new RuleSet("wp-m-l");
  const keyframes = new RuleSet("wp-m-k");
  const overlays = new Map<number, MotionOverlay[]>();

  for (const stage of timeline.stages) {
    for (const slot of stage.slots) {
      const edge = edges[slot.edgeIndex];
      const layers =
        edge.flow === "comet" && liteComet
          ? LITE_COMET
          : resolvePresetLayers(getMotionPreset(edge.flow), { strokeWidth: OVERLAY_STROKE_WIDTH });
      const count = edge.flow === "packet" ? edge.packets ?? 1 : 1;
      let paths = overlays.get(slot.edgeIndex);
      if (!paths) overlays.set(slot.edgeIndex, (paths = []));

      // Faintest first, so that a comet's head is painted over its trail.
      for (const track of trackLayers(layers, count, slot, timeline.loopMs, mode).reverse()) {
        const layerClass = layerRules.add(track.style);
        const keyframesName = keyframes.add(track.keyframes);
        paths.push({ className: `wp-m ${layerClass} ${keyframesName}`, direction: slot.direction });
      }
    }
  }

  const multiplier = Number.isFinite(speedMultiplier) ? Math.max(0.25, Math.min(4, speedMultiplier)) : 1;
  const loopMs = timeline.loopMs / multiplier;
  const css = [
    ".wp-m{display:none;fill:none;stroke-linecap:round}",
    ...layerRules.entries.map(([name, body]) => `.${name}{${body}}`),
    ...keyframes.entries.map(([name, body]) => `@keyframes ${name}{${body}}`),
    // The overlays do not exist unless motion is welcome; the static base always does.
    "@media (prefers-reduced-motion: no-preference){",
    `.wp-m{display:inline;animation:${num(loopMs / 1000)}s linear infinite}`,
    ...keyframes.entries.map(([name]) => `.${name}{animation-name:${name}}`),
    "}",
  ].join("\n");

  // The CSS is ASCII, so its length is its size in bytes.
  if (css.length > MOTION_LIMITS.cssBytes) {
    warnings.push({
      code: "css-too-large",
      message: `${(css.length / 1024).toFixed(1)} KiB of motion CSS exceeds the limit of ${MOTION_LIMITS.cssBytes / 1024} KiB; rendered a static SVG. Use fewer per-edge speeds or a simpler flow.`,
    });
    return staticPlan(true);
  }

  return { mode, stages: timeline.stages.length, loopMs, animatedEdges, css, overlays, fallback: false, warnings };
}

export function describeMotion(spec: MotionSpec, speedMultiplier = 1): MotionInfo {
  const enabled = isMotionEnabled(spec);
  const flow = spec.flow ?? "packet";
  const plan = enabled ? planMotion(spec, speedMultiplier) : undefined;
  return {
    enabled,
    directives: hasMotionDirectives(spec),
    mode: spec.motion ?? "parallel",
    flow,
    speed: spec.speed,
    stages: plan?.stages ?? 0,
    loopMs: plan?.loopMs ?? 0,
    animatedEdges: plan?.animatedEdges ?? 0,
    overrides: enabled ? spec.edges.filter((edge) => edge.flow !== flow).length : 0,
    warnings: plan?.warnings ?? [],
  };
}

interface Track {
  /** Declarations for the layer's look. */
  readonly style: string;
  /** Body of the `@keyframes` rule. */
  readonly keyframes: string;
}

function trackLayers(
  layers: readonly MotionLayer[],
  count: number,
  window: MotionWindow,
  loopMs: number,
  mode: MotionMode
): Track[] {
  const sweeps = layers.filter((layer) => layer.gap === undefined);
  const trainOf = (layer: MotionLayer): number => (count - 1) * (layer.length + PACKET_SPACING);
  const tail = Math.max(0, ...sweeps.map((layer) => layer.offset + trainOf(layer)));
  // Heads run from just before the path until the longest tail has left it. With the same
  // distance as the dash period, no second dash can be on the path at the same time.
  const travel = 100 + 2 * REST_MARGIN + tail;

  return layers.map((layer) => {
    const look = `stroke-width:${num(layer.width)};stroke-opacity:${num(layer.opacity)}`;

    if (layer.gap === undefined) {
      const train = trainOf(layer);
      const dashes: number[] = [];
      for (let i = 1; i < count; i++) dashes.push(layer.length, PACKET_SPACING);
      dashes.push(layer.length, travel - train - layer.length);
      const end = layer.offset + train + REST_MARGIN;
      return {
        style: `${look};stroke-dasharray:${dashes.map(num).join(" ")};stroke-dashoffset:${num(end)}`,
        keyframes: sweepKeyframes(window, end + travel, end),
      };
    }

    const period = layer.length + layer.gap;
    const wanted =
      mode === "cascade" ? CASCADE_MARCH : (100 * loopMs) / (window.endMs - window.startMs);
    // Whole periods only, so that the loop has no seam.
    const march = Math.max(1, Math.round(wanted / period)) * period;
    return {
      style: `${look};stroke-dasharray:${num(layer.length)} ${num(layer.gap)};stroke-dashoffset:${num(layer.offset)}`,
      keyframes:
        mode === "cascade"
          ? gatedKeyframes(window, layer.offset + march, layer.offset)
          : sweepKeyframes({ startPct: 0, endPct: 100 }, layer.offset + march, layer.offset),
    };
  });
}

type PercentWindow = Pick<MotionWindow, "startPct" | "endPct">;

const fromStart = (pct: number): string => (pct === 0 ? "0%" : `0%,${num(pct)}%`);
const untilEnd = (pct: number): string => (pct === 100 ? "100%" : `${num(pct)}%,100%`);

/** Runs the offset from `from` to `to` inside the window and holds it outside. */
function sweepKeyframes({ startPct, endPct }: PercentWindow, from: number, to: number): string {
  return `${fromStart(startPct)}{stroke-dashoffset:${num(from)}}${untilEnd(endPct)}{stroke-dashoffset:${num(to)}}`;
}

/** Repeating dashes cannot rest off the path, so they fade out instead. */
function gatedKeyframes({ startPct, endPct }: PercentWindow, from: number, to: number): string {
  const fade = (endPct - startPct) * FADE;
  return (
    `${fromStart(startPct)}{stroke-dashoffset:${num(from)};opacity:0}` +
    `${num(startPct + fade)}%,${num(endPct - fade)}%{opacity:1}` +
    `${untilEnd(endPct)}{stroke-dashoffset:${num(to)};opacity:0}`
  );
}

/** Plain decimal number: no unit, no exponent, no `-0`. */
function num(value: number): string {
  return String(Number(value.toFixed(4)));
}

/** Names rule bodies on first use and reuses the name for identical ones. */
class RuleSet {
  private readonly names = new Map<string, string>();

  constructor(private readonly prefix: string) {}

  add(body: string): string {
    let name = this.names.get(body);
    if (name === undefined) {
      name = this.prefix + this.names.size;
      this.names.set(body, name);
    }
    return name;
  }

  /** `[name, body]` in order of first use. */
  get entries(): [string, string][] {
    return Array.from(this.names, ([body, name]) => [name, body]);
  }
}
