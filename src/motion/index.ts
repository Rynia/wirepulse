import { MOTION_PRESETS } from "./registry.generated.js";
import type { MotionFlow, MotionPreset } from "./types.js";

// Compile-time check that every built-in flow has a preset.
const builtIns: Readonly<Record<MotionFlow, MotionPreset>> = MOTION_PRESETS;
const presets = new Map<string, MotionPreset>(Object.entries(builtIns));

/** Looks a preset up by id; `undefined` for unknown ids. */
export function getMotionPreset(id: MotionFlow): MotionPreset;
export function getMotionPreset(id: string): MotionPreset | undefined;
export function getMotionPreset(id: string): MotionPreset | undefined {
  return presets.get(id);
}

export { MOTION_PRESETS };
export type { MotionPresetId } from "./registry.generated.js";
export { alignHead, resolvePresetLayers } from "./layers.js";
export { scheduleMotion } from "./scheduler.js";
export type { MotionEdge, MotionGraph, MotionSchedule, MotionSlot } from "./scheduler.js";
export { buildMotionTimeline } from "./timeline.js";
export type {
  MotionStage,
  MotionTimeline,
  MotionTimelineOptions,
  MotionWindow,
  TimedMotionSlot,
} from "./timeline.js";
export type {
  MotionContext,
  MotionDirection,
  MotionFlow,
  MotionLayer,
  MotionMode,
  MotionPreset,
  MotionSpeed,
} from "./types.js";
