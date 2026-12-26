import type { MotionPreset } from "../types.js";

/** Full-length line. With no gap, moving the dash offset changes nothing: it stays still. */
export const solid: MotionPreset = {
  id: "solid",
  label: "Solid",
  layers: ({ strokeWidth }) => [{ length: 100, gap: 0, width: strokeWidth, opacity: 0.85, offset: 0 }],
};
