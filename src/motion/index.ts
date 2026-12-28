export { getMotionPreset } from "./registry.js";
export { MOTION_PRESETS } from "./registry.generated.js";
export type { MotionPresetId } from "./registry.generated.js";
export { alignHead, resolvePresetLayers } from "./layers.js";
export { describeMotion, isMotionEnabled, MOTION_LIMITS, planMotion } from "./plan.js";
export type { MotionInfo, MotionOverlay, MotionPlan, MotionSpec, MotionWarning } from "./plan.js";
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
