import type { FlowSpeed, FlowStyle, MotionMode } from "../types.js";

export type { MotionMode };

/** How an animated edge looks. Every flow is backed by a preset of the same id. */
export type MotionFlow = FlowStyle;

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
   * How far the layer's trailing end sits behind the motion head, `>= 0`. This is also
   * the `stroke-dashoffset` that puts the leading edge on a head at path position 0. Use
   * `alignHead()` rather than computing it by hand. Return trips run along the reversed
   * path, so presets never deal with direction.
   */
  readonly offset: number;
  /** Space before the dash repeats. Omit for a single, non-repeating segment. */
  readonly gap?: number;
}

export interface MotionContext {
  /** Reference stroke width of the overlay in px; layers scale from it. */
  readonly strokeWidth: number;
}

/** Presets return numbers only; the core owns all SVG/CSS so output stays CSP-safe. */
export interface MotionPreset {
  /** Must equal the preset's file name. */
  readonly id: string;
  readonly label: string;
  layers(context: MotionContext): readonly MotionLayer[];
}
