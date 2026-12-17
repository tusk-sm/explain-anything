import { z } from "zod";

const failureEnvelope = z.object({
  diagnosticId: z.uuid(),
  failureKind: z.enum(["validation", "truncated", "size", "timeout", "provider", "cancelled", "internal"]),
});
export function readGenerationFailure(input: unknown) {
  try {
    const parsed = failureEnvelope.safeParse(typeof input === "string" ? JSON.parse(input) : input);
    if (!parsed.success) return null;
    const messages = {
      validation: "The explanation was generated, but the scene failed validation.",
      truncated: "The model stopped before finishing the explanation.",
      size: "The generated explanation exceeded the supported size.",
      timeout: "The model did not finish within the time limit.",
      provider: "The model service could not complete this request.",
      cancelled: "The generation request was interrupted.",
      internal: "The explanation could not be completed because of a service error.",
    };
    return { diagnosticId: parsed.data.diagnosticId, message: messages[parsed.data.failureKind] };
  } catch { return null; }
}
