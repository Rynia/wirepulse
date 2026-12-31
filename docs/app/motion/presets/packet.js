import { alignHead } from "../layers.js";
/** Short, thick capsule: a single unit of data on the wire. */
export const packet = {
    id: "packet",
    label: "Packet",
    layers: ({ strokeWidth }) => [
        { length: 2, width: strokeWidth * 2.5, opacity: 1, offset: alignHead(2) },
    ],
};
