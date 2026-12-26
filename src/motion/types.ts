import type { FlowSpeed } from "../types.js";

/** When edges animate: all at once, or stage by stage in data-flow order. */
export type MotionMode = "parallel" | "cascade";

/** How an animated edge looks. Every flow is backed by a preset of the same id. */
export type MotionFlow = "packet" | "pulse" | "comet" | "dash" | "solid";

export type MotionSpeed = FlowSpeed;

/** `1` travels in declaration order (`from` → `to`), `-1` is the return trip of a `<->` edge. */
export type MotionDirection = 1 | -1;

/**
 * One stroked segment of an animated overlay. `length`, `gap` and `offset` are in
 * normalised path units (`pathLength="100"`), so they are independent of edge length.
 */
export interface MotionLayer {
  /** Visible dash length, `0 < length <= 100`. */
  readonly length: number;
  /** Stroke width in px, `> 0`. */
  readonly width: number;
  /** `0..1`. */
  readonly opacity: number;
  /**
   * `stroke-dashoffset` that puts the layer's leading edge on the motion head when the
   * head is at path position 0. Moving the head to `h` means `offset - h`, for every
   * layer and both directions. Use `alignHead()` rather than computing it by hand.
   */
  readonly offset: number;
  /** Space before the dash repeats. Omit for a single, non-repeating segment. */
  readonly gap?: number;
}

export interface MotionContext {
  /** Stroke width of the static base edge in px. */
  readonly strokeWidth: number;
  readonly direction: MotionDirection;
}

/** Presets return numbers only; the core owns all SVG/CSS so output stays CSP-safe. */
export interface MotionPreset {
  /** Must equal the preset's file name. */
  readonly id: string;
  readonly label: string;
  layers(context: MotionContext): readonly MotionLayer[];
}
