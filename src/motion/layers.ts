import type { MotionContext, MotionDirection, MotionLayer, MotionPreset } from "./types.js";

const LAYER_KEYS = new Set(["length", "width", "opacity", "offset", "gap"]);

/**
 * `MotionLayer.offset` for a segment whose leading edge sits `lag` units behind the
 * motion head. Layers with the same lag stay head-aligned whatever their length.
 */
export function alignHead(length: number, direction: MotionDirection, lag = 0): number {
  // `0 - lag` rather than `-lag`, which would produce -0.
  return direction === 1 ? length + lag : 0 - lag;
}

function checkNumber(where: string, value: unknown, min: number, max: number, exclusiveMin = false): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new TypeError(`${where} must be a finite number`);
  }
  if (value < min || value > max || (exclusiveMin && value === min)) {
    throw new RangeError(`${where} is out of range: ${value}`);
  }
  return value;
}

/**
 * Runs a preset and returns validated, frozen copies of its layers. The renderer must
 * go through this instead of calling `preset.layers()`: it is what guarantees that no
 * string (and therefore no raw SVG/CSS) can come out of a contributed preset.
 */
export function resolvePresetLayers(preset: MotionPreset, context: MotionContext): readonly MotionLayer[] {
  checkNumber("context.strokeWidth", context.strokeWidth, 0, Number.MAX_VALUE, true);
  if (context.direction !== 1 && context.direction !== -1) {
    throw new RangeError("context.direction must be 1 or -1");
  }

  const layers: unknown = preset.layers(context);
  if (!Array.isArray(layers) || layers.length === 0) {
    throw new TypeError(`Motion preset "${preset.id}" must return at least one layer`);
  }

  return Object.freeze(
    Array.from(layers as unknown[], (raw, i) => {
      const where = `Motion preset "${preset.id}" layer ${i}`;
      if (typeof raw !== "object" || raw === null) throw new TypeError(`${where} must be an object`);
      for (const key of Reflect.ownKeys(raw)) {
        if (typeof key !== "string" || !LAYER_KEYS.has(key)) {
          throw new TypeError(`${where} has unknown field "${String(key)}"`);
        }
      }
      const { length, width, opacity, offset, gap } = raw as Record<string, unknown>;
      return Object.freeze({
        length: checkNumber(`${where}.length`, length, 0, 100, true),
        width: checkNumber(`${where}.width`, width, 0, Number.MAX_VALUE, true),
        opacity: checkNumber(`${where}.opacity`, opacity, 0, 1),
        offset: checkNumber(`${where}.offset`, offset, -200, 200),
        ...(gap === undefined ? {} : { gap: checkNumber(`${where}.gap`, gap, 0, 200) }),
      });
    })
  );
}
