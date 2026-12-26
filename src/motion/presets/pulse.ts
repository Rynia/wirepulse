import { alignHead } from "../layers.js";
import type { MotionPreset } from "../types.js";

/** One long, even segment sweeping along the edge. */
export const pulse: MotionPreset = {
  id: "pulse",
  label: "Pulse",
  layers: ({ strokeWidth, direction }) => [
    { length: 14, width: strokeWidth * 1.25, opacity: 0.9, offset: alignHead(14, direction) },
  ],
};
