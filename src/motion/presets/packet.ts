import { alignHead } from "../layers.js";
import type { MotionPreset } from "../types.js";

/** Short, thick capsule: a single unit of data on the wire. */
export const packet: MotionPreset = {
  id: "packet",
  label: "Packet",
  layers: ({ strokeWidth, direction }) => [
    { length: 2, width: strokeWidth * 2.5, opacity: 1, offset: alignHead(2, direction) },
  ],
};
