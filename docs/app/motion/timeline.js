import { scheduleMotion } from "./scheduler.js";
/**
 * Time one edge traversal takes when stages run one after another. Slow enough for the
 * eye to follow a comet from node to node; at 400 ms it reads as a flashing line.
 */
const CASCADE_MS = { slow: 1800, normal: 1200, fast: 720 };
/** Matches the per-edge durations of the v0.7 renderer. */
const PARALLEL_MS = { slow: 3800, normal: 2500, fast: 1500 };
/**
 * Lays the schedule out on one shared loop. All edges of a stage start together, and
 * the next stage starts when the slowest of them has finished.
 */
export function buildMotionTimeline(graph, options = {}) {
    const { mode = "cascade", speed = "normal", sequential, animates, maxStages = Infinity } = options;
    const table = mode === "cascade" ? CASCADE_MS : PARALLEL_MS;
    const defaultMs = durationOf(table, speed);
    let cursor = 0;
    const scheduled = scheduleMotion(graph, mode, sequential).stages;
    const active = animates
        ? scheduled.map((slots) => slots.filter((slot) => animates(slot.edgeIndex))).filter((slots) => slots.length > 0)
        : scheduled;
    const planned = mergeStages(active, maxStages).map((slots) => {
        const startMs = cursor;
        const timed = slots.map((slot) => {
            const edgeSpeed = graph.edges[slot.edgeIndex].speed;
            const duration = edgeSpeed === undefined ? defaultMs : durationOf(table, edgeSpeed);
            cursor = Math.max(cursor, startMs + duration);
            return { slot, endMs: startMs + duration };
        });
        return { startMs, endMs: cursor, timed };
    });
    const dwellMs = mode === "cascade" ? defaultMs : 0;
    // Without edges there is nothing to animate, but 0 would be an invalid duration.
    const loopMs = cursor + dwellMs || defaultMs;
    const window = (startMs, endMs) => ({
        startMs,
        endMs,
        startPct: toPercent(startMs, loopMs),
        endPct: toPercent(endMs, loopMs),
    });
    return {
        mode,
        loopMs,
        dwellMs,
        stages: planned.map(({ startMs, endMs, timed }) => ({
            ...window(startMs, endMs),
            slots: timed.map((entry) => ({ ...entry.slot, ...window(startMs, entry.endMs) })),
        })),
    };
}
/** Spreads the stages evenly over `max` buckets, keeping their order. */
function mergeStages(stages, max) {
    if (stages.length <= max)
        return stages;
    const merged = Array.from({ length: max }, () => []);
    stages.forEach((slots, i) => merged[Math.floor((i * max) / stages.length)].push(...slots));
    return merged;
}
function durationOf(table, speed) {
    // Unvalidated JSON must not turn into `NaN` durations in the SVG.
    if (!Object.hasOwn(table, speed))
        throw new RangeError(`Unknown motion speed "${String(speed)}"`);
    return table[speed];
}
function toPercent(ms, loopMs) {
    return Math.round((ms / loopMs) * 1_000_000) / 10_000;
}
