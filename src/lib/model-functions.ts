import { defineFunction } from "@openuidev/lang-core";
import { z } from "zod";
import { gasInputs, gasPositions, rangeInputs, rangeValues, waveInputs, wavePoints } from "./live-scene.ts";

export function checkedFunction<P extends z.ZodObject, R extends z.ZodType>(
  name: string, description: string, params: P, returns: R, compute: (args: z.output<P>) => z.input<R>,
) {
  return defineFunction<P, z.ZodType>({
    name, description, params, returns,
    fn: (input) => {
      // OpenUI's JSON-schema evaluation is permissive. Enforce the original schemas before and after compute.
      const args = params.safeParse(input);
      if (!args.success) throw new Error("Parameters out of bounds or invalid.");
      const output = returns.safeParse(compute(args.data));
      if (!output.success) throw new Error("Result out of bounds or invalid.");
      return output.data;
    },
  });
}

const finite = z.number().min(-1e12).max(1e12);
export const mathFunctions = [
  checkedFunction("Sin", "Sine of an angle in radians.", z.object({ x: finite }), z.number(), ({ x }) => Math.sin(x)),
  checkedFunction("Cos", "Cosine of an angle in radians.", z.object({ x: finite }), z.number(), ({ x }) => Math.cos(x)),
  checkedFunction("Sqrt", "Square root; negative input gives 0.", z.object({ x: finite }), z.number(), ({ x }) => Math.sqrt(Math.max(0, x))),
  checkedFunction("Pow", "base raised to exponent.", z.object({ base: finite, exponent: z.number().min(-20).max(20) }),
    z.number().min(-1e15).max(1e15), ({ base, exponent }) => base ** exponent),
  checkedFunction("Clamp", "Limit value to the range min..max.", z.object({ value: finite, min: finite, max: finite }),
    z.number(), ({ value, min, max }) => Math.min(Math.max(value, min), max)),
  checkedFunction("Range",
    "count evenly spaced numbers from start to end inclusive (2-400). Use with @Each to sample a curve, e.g. @Each(@Range(0, 4, 81), x, {x: 40 + 80 * x, y: 210 - 40 * x * x}).",
    rangeInputs, z.array(z.number()), rangeValues),
  checkedFunction("GasMolecules",
    "Positions of count idealized elastic balls (2-120) bouncing inside a rectangle at (x0, y0) with width and height in canvas units, each moving at speed units per time unit for the given time. Same inputs give the same positions; seed (0-9999) picks a different arrangement. Draw the box as a rect and the points as dots. Models an ideal gas: constant speeds, no interactions.",
    gasInputs, z.array(z.object({ x: z.number(), y: z.number() })), gasPositions),
  checkedFunction("Wave",
    "Points of a sine wave for a LiveScene path: starts at (x0, y0), extends length to the right, amplitude and wavelength in canvas units, phase in radians (use e.g. 6.283 * $t to make it travel right).",
    waveInputs, z.array(z.object({ x: z.number(), y: z.number() })), wavePoints),
];
