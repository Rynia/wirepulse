import { alignHead } from "../layers.js";
import type { MotionPreset } from "../types.js";

/**
 * Marching dashes. `length + gap` divides 100, so a full pass along the edge is seamless.
 * The gap leaves room for the round caps, which would close it on short edges.
 */
export const dash: MotionPreset = {
  id: "dash",
  label: "Dash",
  layers: ({ strokeWidth }) => [
    { length: 4, gap: 6, width: strokeWidth, opacity: 0.88, offset: alignHead(4) },
  ],
};
