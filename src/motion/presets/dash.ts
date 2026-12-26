import { alignHead } from "../layers.js";
import type { MotionPreset } from "../types.js";

/** Marching dashes. `length + gap` divides 100, so a full pass along the edge is seamless. */
export const dash: MotionPreset = {
  id: "dash",
  label: "Dash",
  layers: ({ strokeWidth, direction }) => [
    { length: 3, gap: 2, width: strokeWidth, opacity: 0.88, offset: alignHead(3, direction) },
  ],
};
