import { MOTION_PRESETS } from "./registry.generated.js";
// Compile-time check that every built-in flow has a preset.
const builtIns = MOTION_PRESETS;
const presets = new Map(Object.entries(builtIns));
export function getMotionPreset(id) {
    return presets.get(id);
}
