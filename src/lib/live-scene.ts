import { z } from "zod";

export const liveWidth = 400;
export const liveHeight = 240;
// Coordinates outside the canvas are allowed (objects may travel off-screen) but bounded.
const coordinate = z.number().min(-2000).max(2000);
const point = z.strictObject({ x: coordinate, y: coordinate });
const color = z.enum(["ink", "muted", "blue", "orange", "green", "purple", "teal", "rose"]);
const stateVar = z.string().regex(/^\x24[a-z][a-z0-9_]{0,63}$/i);
const observe = z.literal(true).optional().describe("Mark the one graphical object measured by the experiment check.");
const id = z.string().regex(/^[a-z][a-z0-9_]{0,39}$/i).optional();
// dragX/dragY: dragging the object writes its canvas coordinate into the variable.
// click + clickValue: clicking sets the variable, e.g. picking a part of a diagram.
const manipulation = {
  label: z.string().trim().min(1).max(100).optional(),
  dragX: stateVar.optional(), dragY: stateVar.optional(),
  // Drag bounds keep the object inside its physical domain, like min/max on a slider.
  dragXMin: z.number().min(-2000).max(2000).optional(), dragXMax: z.number().min(-2000).max(2000).optional(),
  dragYMin: z.number().min(-2000).max(2000).optional(), dragYMax: z.number().min(-2000).max(2000).optional(),
  click: stateVar.optional(), clickValue: z.number().min(-1e9).max(1e9).optional(),
};
const style = {
  id,
  color: color.optional(),
  fill: z.boolean().optional(),
  dashed: z.boolean().optional(),
  width: z.number().min(0.5).max(100).optional(),
  opacity: z.number().min(0).max(1).optional(),
  observe,
};

export const liveObject = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("circle"), x: coordinate, y: coordinate, r: z.number().min(0).max(400), ...style, ...manipulation }),
  z.strictObject({ kind: z.literal("rect"), x: coordinate, y: coordinate,
    w: z.number().min(0).max(2000), h: z.number().min(0).max(2000), ...style, ...manipulation }),
  z.strictObject({ kind: z.literal("line"), x1: coordinate, y1: coordinate, x2: coordinate, y2: coordinate,
    arrow: z.boolean().optional(), ...style, ...manipulation }),
  z.strictObject({ kind: z.literal("dots"), points: z.array(point).min(0).max(400),
    r: z.number().min(0.5).max(60), fill: z.literal(true).optional(), color: color.optional(), opacity: z.number().min(0).max(1).optional(), observe, id }),
  z.strictObject({ kind: z.literal("path"), points: z.array(point).min(2).max(400), closed: z.boolean().optional(), ...style, ...manipulation }),
  z.strictObject({ kind: z.literal("text"), id, x: coordinate, y: coordinate,
    text: z.union([z.string(), z.number()]).transform(String).pipe(z.string().max(80)),
    size: z.number().min(8).max(32).optional(), anchor: z.enum(["start", "middle", "end"]).optional(), color: color.optional(), opacity: z.number().min(0).max(1).optional(), ...manipulation }),
]);

export const liveObjectChecked = liveObject.superRefine((object, ctx) => {
  if ("click" in object && object.click && object.clickValue === undefined)
    ctx.addIssue({ code: "custom", message: "click requires clickValue" });
});

export const liveObjects = z.array(liveObjectChecked).min(1).max(120);
export type LiveObject = z.infer<typeof liveObject>;

export function objectPoints(object: LiveObject): Array<{ x: number; y: number }> {
  if (object.kind === "path" || object.kind === "dots") return object.points;
  if (object.kind === "line") return [{ x: object.x1, y: object.y1 }, { x: object.x2, y: object.y2 }];
  return [{ x: object.x, y: object.y }];
}

export function objectBounds(object: LiveObject) {
  const points = objectPoints(object);
  const x = Math.min(...points.map((p) => p.x)), y = Math.min(...points.map((p) => p.y));
  const radius = object.kind === "circle" || object.kind === "dots" ? object.r : 0;
  return { x: x - radius, y: y - radius,
    w: object.kind === "rect" ? object.w : Math.max(...points.map((p) => p.x)) - x + 2 * radius,
    h: object.kind === "rect" ? object.h : Math.max(...points.map((p) => p.y)) - y + 2 * radius };
}

export const liveTiming = z.object({
  duration: z.number().positive().max(1e9),
  speed: z.number().positive().max(1e9),
}).refine(({ duration, speed }) => duration / speed >= 0.5 && duration / speed <= 120);

export const waveInputs = z.object({
  x0: coordinate, y0: coordinate, length: z.number().positive().max(2000),
  amplitude: z.number().min(0).max(400), wavelength: z.number().min(2).max(4000), phase: z.number().min(-1e7).max(1e7),
});

// Sampled sine curve as a path, so the model can draw waves without listing points.
export function wavePoints({ x0, y0, length, amplitude, wavelength, phase }: z.infer<typeof waveInputs>) {
  const count = Math.min(400, Math.max(2, Math.ceil(length / 2) + 1));
  return Array.from({ length: count }, (_, i) => {
    const x = (length * i) / (count - 1);
    return { x: x0 + x, y: y0 - amplitude * Math.sin(2 * Math.PI * x / wavelength - phase) };
  });
}

export const rangeInputs = z.object({
  start: z.number().min(-1e6).max(1e6),
  end: z.number().min(-1e6).max(1e6),
  count: z.number().int().min(2).max(400),
});
export function rangeValues({ start, end, count }: z.infer<typeof rangeInputs>) {
  return Array.from({ length: count }, (_, i) => start + (end - start) * i / (count - 1));
}

export const gasInputs = z.object({
  x0: z.number().min(-2000).max(2000),
  y0: z.number().min(-2000).max(2000),
  width: z.number().min(2).max(800),
  height: z.number().min(2).max(600),
  count: z.number().int().min(0).max(120),
  speed: z.number().min(0).max(600),
  time: z.number().min(0).max(1e6),
  seed: z.number().int().min(0).max(9999),
});

function mulberry32(seed: number) {
  let a = seed + 1;
  return () => {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

// Idealized elastic balls: each particle keeps one random direction and speed,
// bouncing off the box walls. Position is a closed-form fold of (x0 + v·t), so
// any t evaluates in O(count) with no simulation state.
export function gasPositions({ x0, y0, width, height, count, speed, time, seed }: z.infer<typeof gasInputs>) {
  const random = mulberry32(seed * 7919 + count);
  const fold = (u: number, size: number) => {
    const m = ((u % (2 * size)) + 2 * size) % (2 * size);
    return m <= size ? m : 2 * size - m;
  };
  return Array.from({ length: count }, () => {
    const px = random() * width;
    const py = random() * height;
    const angle = random() * 2 * Math.PI;
    return {
      x: x0 + fold(px + Math.cos(angle) * speed * time, width),
      y: y0 + fold(py + Math.sin(angle) * speed * time, height),
    };
  });
}
