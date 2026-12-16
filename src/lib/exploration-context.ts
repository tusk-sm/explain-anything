import { z } from "zod";

export const explorationState = z.record(z.string().regex(/^\$[a-z][a-z0-9_]{0,63}$/i), z.number())
  .refine((state) => Object.keys(state).length <= 32);

export function declaredNumericState(
  defaults: Record<string, unknown>, current: Record<string, unknown>,
): z.infer<typeof explorationState> {
  const state = Object.fromEntries(Object.entries(current)
    .filter(([name, value]) => Object.hasOwn(defaults, name) && typeof defaults[name] === "number" && Number.isFinite(value))
    .slice(0, 32));
  const checked = explorationState.safeParse(state);
  return checked.success ? checked.data : {};
}
