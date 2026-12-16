import { z } from "zod";

export const generationMode = z.enum(["planned", "direct"]);
export type GenerationMode = z.infer<typeof generationMode>;

export function configuredGenerationMode(value: string | undefined): GenerationMode {
  return generationMode.parse(value?.trim() || "planned");
}
