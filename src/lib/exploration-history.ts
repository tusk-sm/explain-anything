import { z } from "zod";
import { explorationState } from "./exploration-context.ts";
import { followUpQuestions } from "./follow-up-questions.ts";
import { MAX_QUESTION_LENGTH } from "./limits.ts";
import { MAX_PROGRAM_BYTES } from "./program-stream.ts";
import { experimentCheck } from "./experiment-check.ts";

export const historyKey = "explain-anything:explorations:v1";
export const historyLimit = 8;

export const savedExploration = z.strictObject({
  id: z.uuid(),
  title: z.string().trim().min(1).max(100),
  question: z.string().trim().min(1).max(MAX_QUESTION_LENGTH).optional(),
  followUps: followUpQuestions.optional().catch(undefined),
  program: z.string().min(1).max(MAX_PROGRAM_BYTES),
  registry: z.string().min(1).max(100),
  state: explorationState.optional(),
  contract: experimentCheck.optional(),
});

export type SavedExploration = z.infer<typeof savedExploration>;

export function readHistory(snapshot: string): SavedExploration[] {
  if (snapshot.length > 3 * MAX_PROGRAM_BYTES * historyLimit) return [];
  try {
    const entries = z.array(z.unknown()).max(historyLimit).parse(JSON.parse(snapshot));
    const ids = new Set<string>();
    return entries.flatMap((entry) => {
      const result = savedExploration.safeParse(entry);
      if (!result.success || ids.has(result.data.id)) return [];
      ids.add(result.data.id);
      return [result.data];
    });
  } catch {
    return [];
  }
}
