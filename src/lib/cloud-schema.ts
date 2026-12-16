import { z } from "zod";
import { savedExploration } from "./exploration-history.ts";

export const cloudExploration = savedExploration.extend({
  createdAt: z.iso.datetime(),
});
export type CloudExploration = z.infer<typeof cloudExploration>;
export const sharedExploration = z.strictObject({
  exploration: savedExploration,
  likes: z.number().int().nonnegative(),
  liked: z.boolean(),
});
export const credentials = z.strictObject({
  action: z.enum(["signin", "signup"]),
  email: z.email().max(254),
  password: z.string().min(1).max(128),
}).refine((input) => input.action !== "signup" || input.password.length >= 8);

export function questionKey(question: string) {
  // Keep punctuation and word order: similar wording can ask a different question.
  return question.normalize("NFC").trim().replace(/\s+/gu, " ");
}
