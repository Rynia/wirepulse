import { alignHead } from "../layers.js";
import type { MotionPreset } from "../types.js";

/** Bright head with a two-step fading trail, built from stacked strokes instead of a blur. */
export const comet: MotionPreset = {
  id: "comet",
  label: "Comet",
  layers: ({ strokeWidth }) => [
    { length: 3, width: strokeWidth * 1.25, opacity: 1, offset: alignHead(3) },
    { length: 9, width: strokeWidth, opacity: 0.45, offset: alignHead(9) },
    { length: 18, width: strokeWidth, opacity: 0.15, offset: alignHead(18) },
  ],
};
