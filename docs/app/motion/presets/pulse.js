import { alignHead } from "../layers.js";
/** One long, even segment sweeping along the edge. */
export const pulse = {
    id: "pulse",
    label: "Pulse",
    layers: ({ strokeWidth }) => [
        { length: 14, width: strokeWidth * 1.25, opacity: 0.9, offset: alignHead(14) },
    ],
};
