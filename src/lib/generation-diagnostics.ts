export type FailureKind = "validation" | "truncated" | "size" | "timeout" | "provider" | "cancelled" | "internal";
export type GenerationAttempt = {
  stage: "plan" | "scene"; source: string; failure: string; kind?: FailureKind;
  details?: readonly string[]; error?: ReturnType<typeof safeGenerationError>;
};

export function redactDiagnosticText(text: string) {
  for (const [name, value] of Object.entries(process.env)) {
    if (/(?:KEY|SECRET|TOKEN|PASSWORD|DATABASE_URL)$/i.test(name) && value && value.length >= 8)
      text = text.split(value).join("[redacted]");
  }
  return text.replace(/\b(?:sk-or-|sk-ant-|sb_secret_|sb_publishable_|re_)[A-Za-z0-9_-]{12,}/g, "[redacted]")
    .replace(/(Bearer\s+)[A-Za-z0-9._-]+/gi, "$1[redacted]")
    .replace(/(postgres(?:ql)?:\/\/)[^\s"']+/gi, "$1[redacted]");
}

// Never serialize the SDK error: it can include request headers and credentials.
export function safeGenerationError(error: unknown) {
  const record = typeof error === "object" && error !== null ? error as Record<string, unknown> : {};
  return {
    name: typeof record.name === "string" ? record.name.slice(0, 100) : "Error",
    message: redactDiagnosticText(typeof record.message === "string" ? record.message : String(error)).slice(0, 2000),
    ...(typeof record.statusCode === "number" && { statusCode: record.statusCode }),
    ...(typeof record.code === "string" && { code: record.code.slice(0, 100) }),
  };
}

export function interruptionKind(error: unknown, signal: AbortSignal, timedOut: boolean, oversized: boolean): FailureKind {
  if (oversized) return "size";
  if (signal.aborted) return signal.reason?.name === "TimeoutError" ? "timeout" : "cancelled";
  if (timedOut || (error instanceof Error && error.name === "TimeoutError")) return "timeout";
  if (error instanceof Error && ["ReferenceError", "SyntaxError"].includes(error.name)) return "internal";
  if (typeof error === "object" && error !== null && "path" in error && "syscall" in error) return "internal";
  return "provider";
}

export class GenerationAbortedError extends Error {
  evaluation: unknown;
  constructor(signal: AbortSignal, evaluation: unknown) {
    super("The generation request was cancelled.");
    this.name = signal.reason?.name === "TimeoutError" ? "TimeoutError" : "AbortError";
    this.evaluation = evaluation;
  }
}
