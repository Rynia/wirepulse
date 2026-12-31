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
