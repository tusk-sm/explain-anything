import { z } from "zod";

export const experimentInteraction = z.enum(["direct", "explore", "dragX", "dragY", "click", "slider", "choice", "timeline", "sequence", "motion", "map", "none"]);
export const isStepMode = (mode: string): mode is "sequence" | "motion" => mode === "sequence" || mode === "motion";

const readingNumber = z.number().min(-1e9).max(1e9);
const measurementFields = {
  label: z.string().trim().min(1).max(80),
  unit: z.string().trim().min(1).max(20),
  min: readingNumber,
  max: readingNumber,
};
export const measurementSpec = z.strictObject(measurementFields).refine(({ min, max }) => min < max);
export const sceneMeasurement = z.strictObject({ ...measurementFields, value: readingNumber })
  .refine(({ min, max, value }) => min < max && value >= min && value <= max);

export const sceneState = z.string().regex(/^\x24[a-z][a-z0-9_]{0,63}$/i);
export const sceneId = z.string().regex(/^[a-z][a-z0-9_]{0,39}$/i);
export const sceneAction = z.strictObject({
  state: sceneState, target: sceneId,
  label: z.string().trim().min(1).max(100),
  interaction: z.enum(["dragX", "dragY", "click"]),
  from: readingNumber, to: readingNumber,
});
export const sceneCheck = z.strictObject({
  state: sceneState,
  from: z.number().min(-1e9).max(1e9),
  to: z.number().min(-1e9).max(1e9),
  property: z.enum(["x", "y", "length", "width", "height", "radius", "opacity", "count", "color", "onsetTime"]),
  direction: z.enum(["increase", "decrease", "change"]),
  atTime: z.number().min(0).max(1e9).optional(),
  measurement: measurementSpec.optional(),
});
export const explorationCheck = sceneCheck.extend({
  effect: sceneId,
  given: z.record(sceneState, readingNumber).optional(),
});

export const exploration = z.strictObject({
  actions: z.array(sceneAction).min(1).max(6),
  checks: z.array(explorationCheck).min(1).max(12),
}).refine(({ actions, checks }) => {
  const states = new Set(actions.map((action) => action.state));
  if (states.size !== actions.length || states.has("$t")) return false;
  const inRange = (value: number, action: z.infer<typeof sceneAction>) =>
    value >= Math.min(action.from, action.to) && value <= Math.max(action.from, action.to)
    && (action.interaction !== "click" || value === action.from || value === action.to);
  if (actions.some((a) => a.from === a.to || (a.interaction !== "click"
    && [a.from, a.to].some((v) => !Number.isInteger(v) || v < 0 || v > (a.interaction === "dragX" ? 400 : 240))))) return false;
  // Two axes may belong to one body; a click and a drag must not compete on it.
  for (const a of actions) {
    const peers = actions.filter((b) => b.target === a.target);
    if (peers.filter((b) => b.interaction === a.interaction).length !== 1
      || (a.interaction === "click" && peers.length !== 1)) return false;
    if (!checks.some((c) => c.state === a.state)) return false;
  }
  return checks.every((c) => {
    const a = actions.find((a) => a.state === c.state);
    return a && c.from !== c.to && inRange(c.from, a) && inRange(c.to, a)
      && c.effect !== a.target && !c.measurement
      && (c.property !== "color" || c.direction === "change")
      && (c.atTime === undefined || c.property !== "onsetTime")
      && Object.entries(c.given ?? {}).every(([state, value]) => {
        const fixed = actions.find((a) => a.state === state);
        return fixed && state !== c.state && inRange(value, fixed);
      });
  });
});

export const experimentCheck = z.strictObject({
  interaction: experimentInteraction,
  check: sceneCheck.nullable(),
  fallback: z.literal(true).optional(),
  actions: z.array(sceneAction).optional(),
  checks: z.array(explorationCheck).optional(),
}).refine(({ interaction, check, fallback, actions, checks }) => {
  if (fallback && interaction !== "none") return false;
  if (interaction === "explore") return check === null && exploration.safeParse({ actions, checks }).success;
  if (actions || checks) return false;
  return interaction === "direct" || interaction === "map" || interaction === "none" || isStepMode(interaction)
    ? check === null
    : check && check.from !== check.to && (check.property !== "color" || check.direction === "change")
      && (check.property !== "onsetTime" || interaction !== "timeline")
      && (check.atTime === undefined || (interaction !== "timeline" && check.property !== "onsetTime"));
});

export type ExperimentCheck = z.infer<typeof experimentCheck>;
