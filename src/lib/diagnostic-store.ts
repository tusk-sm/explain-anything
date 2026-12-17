import { createHash, randomUUID } from "node:crypto";
import { chmod, mkdir, open, readdir, readFile, stat, unlink } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { redactDiagnosticText, type FailureKind } from "./generation-diagnostics.ts";
import { MAX_PROGRAM_BYTES } from "./program-stream.ts";
import { MAX_QUESTION_LENGTH } from "./limits.ts";

export const diagnosticDirectory = join(process.cwd(), ".data", "generation-failures");
const maxRecords = 200;
const maxAgeMs = 14 * 24 * 60 * 60 * 1000;
const maxRecordBytes = 2 * 1024 * 1024;
const attemptSchema = z.object({
  stage: z.enum(["plan", "scene"]), source: z.string().transform((text) => text.slice(0, MAX_PROGRAM_BYTES)), failure: z.string().transform((text) => text.slice(0, 4000)),
  kind: z.enum(["validation", "truncated", "size", "timeout", "provider", "cancelled", "internal"]).optional(),
  details: z.array(z.string().transform((text) => text.slice(0, 4000))).transform((items) => items.slice(0, 30)).optional(),
  error: z.object({ name: z.string(), message: z.string().max(2000), statusCode: z.number().optional(), code: z.string().optional() }).optional(),
});
const evaluationSchema = z.object({
  attempts: z.array(attemptSchema).max(5),
  metrics: z.array(z.object({ stage: z.string(), ms: z.number(), finishReason: z.string() }).passthrough()).max(6),
}).passthrough();

export type FailureReport = {
  id: string; requestId: string; question: string; model: string; mode: string;
  registry: string; kind: FailureKind; elapsedMs: number; evaluation: unknown;
  limits: { planMs: number; sceneMs: number; planTokens: number; sceneTokens: number; programBytes: number };
  reasoning: string;
  endpoint?: string;
};

async function prune(directory: string) {
  const files = await readdir(directory);
  const records = (await Promise.all(files.filter((name) => /^[\da-f-]{36}\.json$/i.test(name)).map(async (name) => {
    try { return { name, time: (await stat(join(directory, name))).mtimeMs }; } catch { return null; }
  }))).filter((item) => item !== null).sort((a, b) => b.time - a.time);
  await Promise.all(records.filter((item, index) => index >= maxRecords || Date.now() - item.time > maxAgeMs)
    .map((item) => unlink(join(directory, item.name)).catch(() => {})));
}

export async function diagnosticVersions() {
  const hash = (file: Promise<Buffer>) => file.then((content) => createHash("sha256").update(content).digest("hex")).catch(() => "unavailable");
  // Literal paths keep Next.js file tracing restricted to these source files.
  const values = await Promise.all([
    hash(readFile(join(process.cwd(), "prompts/system.md"))),
    hash(readFile(join(process.cwd(), "src/generated/spec.json"))),
    hash(readFile(join(process.cwd(), "src/lib/experiment-plan.ts"))),
    hash(readFile(join(process.cwd(), "src/lib/scene-draft.ts"))),
    hash(readFile(join(process.cwd(), "src/lib/step-draft.ts"))),
    hash(readFile(join(process.cwd(), "src/lib/generate-experiment.ts"))),
    hash(readFile(join(process.cwd(), "src/lib/program-validation.ts"))),
    hash(readFile(join(process.cwd(), "src/lib/llm-client.ts"))),
  ]);
  return Object.fromEntries(["prompts/system.md", "src/generated/spec.json", "src/lib/experiment-plan.ts", "src/lib/scene-draft.ts", "src/lib/step-draft.ts", "src/lib/generate-experiment.ts", "src/lib/program-validation.ts", "src/lib/llm-client.ts"].map((path, index) => [path, values[index]]));
}

export async function saveFailureReport(report: FailureReport, directory = diagnosticDirectory): Promise<boolean> {
  try {
    z.uuid().parse(report.id);
    z.uuid().parse(report.requestId);
    z.string().max(MAX_QUESTION_LENGTH).parse(report.question);
    const evaluation = evaluationSchema.parse(report.evaluation);
    const record = { version: 1, ...report, evaluation, createdAt: new Date().toISOString(), versions: await diagnosticVersions() };
    let payload = redactDiagnosticText(JSON.stringify(record));
    if (Buffer.byteLength(payload, "utf8") > maxRecordBytes) {
      payload = redactDiagnosticText(JSON.stringify({ ...record, sourceTruncated: true, evaluation: {
        attempts: evaluation.attempts.map((attempt) => ({ ...attempt, source: attempt.source.slice(0, 16000) })), metrics: evaluation.metrics,
      } }));
    }
    await mkdir(directory, { recursive: true, mode: 0o700 });
    await chmod(directory, 0o700);
    const handle = await open(join(directory, `${report.id}.json`), "wx", 0o600);
    try { await handle.writeFile(payload, "utf8"); } finally { await handle.close(); }
    await prune(directory).catch(() => {});
    return true;
  } catch { return false; }
}

export function newDiagnosticId() { return randomUUID(); }

export function reportKind(evaluation: unknown): FailureKind {
  const parsed = evaluationSchema.safeParse(evaluation);
  return parsed.success ? parsed.data.attempts.at(-1)?.kind ?? "validation" : "internal";
}
