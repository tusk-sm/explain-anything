import { z } from "zod";

const label = z.string().trim().min(1).max(100);
const detail = z.string().trim().min(1).max(300);
const frame = { title: label, detail };
const token = z.strictObject({
  value: z.string().trim().min(1).max(18),
  highlight: z.boolean().optional(),
  muted: z.boolean().optional(),
});
const actor = z.strictObject({
  label: z.string().trim().min(1).max(24),
  kind: z.enum(["body", "vehicle", "marker"]),
  color: z.enum(["blue", "orange", "green", "purple", "teal", "rose"]),
  size: z.enum(["small", "medium", "large"]).optional(),
  faces: z.number().int().min(0).max(7).optional(),
});
const pose = z.strictObject({
  x: z.number().min(8).max(92),
  y: z.number().min(8).max(49),
  heading: z.number().min(-3600).max(3600).optional(),
});

const sequence = z.strictObject({
  kind: z.literal("sequence"),
  lanes: z.array(label).min(1).max(3),
  frames: z.array(z.strictObject({ ...frame, rows: z.array(z.array(token).max(18)).min(1).max(3) })).min(2).max(12),
});
const motion = z.strictObject({
  kind: z.literal("motion"),
  actors: z.array(actor).min(1).max(8),
  frames: z.array(z.strictObject({ ...frame, poses: z.array(pose).min(1).max(8) })).min(2).max(12),
});

const stepModel = z.discriminatedUnion("kind", [sequence, motion]).superRefine((model, context) => {
  const report = (message: string) => context.addIssue({ code: "custom", path: ["frames"], message });
  if (model.kind === "sequence") {
    if (model.frames.some((step) => step.rows.length !== model.lanes.length || step.rows.every((row) => row.length === 0)))
      return report("Each step needs one row per lane and at least one visible token.");
    const values = model.frames.map((step) => JSON.stringify(step.rows.map((row) => row.map((item) => [item.value, item.muted ?? false]))));
    if (new Set(values).size < 2) report("The sequence itself must change across the steps.");
  } else {
    if (model.frames.some((step) => step.poses.length !== model.actors.length))
      return report("Each frame needs one pose per actor, in actor order.");
    for (const [index, actor] of model.actors.entries()) {
      if (actor.faces === undefined) continue;
      const target = actor.faces;
      if (target === index || target >= model.actors.length)
        return report("A facing actor needs a different existing actor as its target.");
      if (model.frames.some(({ poses }) => {
        const own = poses[index];
        const other = poses[target];
        return own.heading !== undefined || (own.x === other.x && own.y === other.y);
      })) return report("For an actor with faces, omit its heading and keep its centre distinct from the target.");
    }
    const values = model.frames.map((step) => JSON.stringify(step.poses.map(({ x, y, heading }) => [x, y, heading ?? 0])));
    if (new Set(values).size < 2) report("At least one actor must move or turn.");
  }
});

export const stepSceneProps = z.strictObject({ title: label, model: stepModel, caption: detail });
export type StepSceneProps = z.infer<typeof stepSceneProps>;

type Motion = Extract<StepSceneProps["model"], { kind: "motion" }>;

export function stepHeading(model: Motion, index: number, actor: number) {
  const target = model.actors[actor].faces;
  if (target === undefined) return model.frames[index].poses[actor].heading;

  let heading = 0;
  for (const { poses } of model.frames.slice(0, index + 1)) {
    const own = poses[actor];
    const other = poses[target];
    const angle = Math.atan2(other.y - own.y, other.x - own.x) * 180 / Math.PI;
    heading = angle + 360 * Math.round((heading - angle) / 360);
  }
  return heading;
}
