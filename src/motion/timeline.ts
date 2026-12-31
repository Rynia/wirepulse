import { scheduleMotion, type MotionGraph, type MotionSlot } from "./scheduler.js";
import type { MotionMode, MotionSpeed } from "./types.js";

/**
 * Time one edge traversal takes when stages run one after another. Slow enough for the
 * eye to follow a comet from node to node; at 400 ms it reads as a flashing line.
 */
const CASCADE_MS: Readonly<Record<MotionSpeed, number>> = { slow: 1800, normal: 1200, fast: 720 };

/** Matches the per-edge durations of the v0.7 renderer. */
const PARALLEL_MS: Readonly<Record<MotionSpeed, number>> = { slow: 3800, normal: 2500, fast: 1500 };

/** Active part of the shared loop, in ms and as `@keyframes` percentages. */
export interface MotionWindow {
  readonly startMs: number;
  readonly endMs: number;
  readonly startPct: number;
  readonly endPct: number;
}

export interface TimedMotionSlot extends MotionSlot, MotionWindow {}

export interface MotionStage extends MotionWindow {
  readonly slots: readonly TimedMotionSlot[];
}

export interface MotionTimeline {
  readonly mode: MotionMode;
  /**
   * `animation-duration` for every animated edge in the diagram. Edges differ only in
   * their keyframe percentages, so loops cannot drift apart.
   */
  readonly loopMs: number;
  /** Rest at the end of the loop, after the last stage. */
  readonly dwellMs: number;
  readonly stages: readonly MotionStage[];
}

export interface MotionTimelineOptions {
  /** Default `cascade`. */
  readonly mode?: MotionMode;
  /** Diagram-wide speed; an edge's own `speed` wins. Default `normal`. */
  readonly speed?: MotionSpeed;
  /** Cascade in declaration order instead of data-flow order; see `scheduleMotion`. */
  readonly sequential?: boolean;
  /** Edges that never move (`solid`) still order the flow, but get no slot and no time. */
  readonly animates?: (edgeIndex: number) => boolean;
  /** Merge neighbouring stages until at most this many are left. */
  readonly maxStages?: number;
}

/**
 * Lays the schedule out on one shared loop. All edges of a stage start together, and
 * the next stage starts when the slowest of them has finished.
 */
export function buildMotionTimeline(graph: MotionGraph, options: MotionTimelineOptions = {}): MotionTimeline {
  const { mode = "cascade", speed = "normal", sequential, animates, maxStages = Infinity } = options;
  const table = mode === "cascade" ? CASCADE_MS : PARALLEL_MS;
  const defaultMs = durationOf(table, speed);

  let cursor = 0;
  const scheduled = scheduleMotion(graph, mode, sequential).stages;
  const active = animates
    ? scheduled.map((slots) => slots.filter((slot) => animates(slot.edgeIndex))).filter((slots) => slots.length > 0)
    : scheduled;
  const planned = mergeStages(active, maxStages).map((slots) => {
    const startMs = cursor;
    const timed = slots.map((slot) => {
      const edgeSpeed = graph.edges[slot.edgeIndex].speed;
      const duration = edgeSpeed === undefined ? defaultMs : durationOf(table, edgeSpeed);
      cursor = Math.max(cursor, startMs + duration);
      return { slot, endMs: startMs + duration };
    });
    return { startMs, endMs: cursor, timed };
  });

  const dwellMs = mode === "cascade" ? defaultMs : 0;
  // Without edges there is nothing to animate, but 0 would be an invalid duration.
  const loopMs = cursor + dwellMs || defaultMs;

  const window = (startMs: number, endMs: number): MotionWindow => ({
    startMs,
    endMs,
    startPct: toPercent(startMs, loopMs),
    endPct: toPercent(endMs, loopMs),
  });

  return {
    mode,
    loopMs,
    dwellMs,
    stages: planned.map(({ startMs, endMs, timed }) => ({
      ...window(startMs, endMs),
      slots: timed.map((entry) => ({ ...entry.slot, ...window(startMs, entry.endMs) })),
    })),
  };
}

/** Spreads the stages evenly over `max` buckets, keeping their order. */
function mergeStages(
  stages: readonly (readonly MotionSlot[])[],
  max: number
): readonly (readonly MotionSlot[])[] {
  if (stages.length <= max) return stages;
  const merged: MotionSlot[][] = Array.from({ length: max }, () => []);
  stages.forEach((slots, i) => merged[Math.floor((i * max) / stages.length)].push(...slots));
  return merged;
}

function durationOf(table: Readonly<Record<MotionSpeed, number>>, speed: MotionSpeed): number {
  // Unvalidated JSON must not turn into `NaN` durations in the SVG.
  if (!Object.hasOwn(table, speed)) throw new RangeError(`Unknown motion speed "${String(speed)}"`);
  return table[speed];
}

function toPercent(ms: number, loopMs: number): number {
  return Math.round((ms / loopMs) * 1_000_000) / 10_000;
}
