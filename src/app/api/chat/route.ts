import { createUIMessageStream, createUIMessageStreamResponse } from "ai";
import { z } from "zod";
import { generateExperiment } from "@/lib/generate-experiment";
import { configuredGenerationMode } from "@/lib/generation-mode";
import { MAX_QUESTION_LENGTH, PLAN_TIMEOUT_MS, SCENE_TIMEOUT_MS, PLAN_MAX_OUTPUT_TOKENS, SCENE_MAX_OUTPUT_TOKENS } from "@/lib/limits";
import { cloudConfigured, supabaseServer } from "@/lib/supabase-server";
import { storeScene } from "@/lib/cloud-store";
import { promptLibrary, validateSavedScene, serverParser } from "@/lib/server-scene";
import { questionKey } from "@/lib/cloud-schema";
import { newDiagnosticId, reportKind, saveFailureReport } from "@/lib/diagnostic-store";
import { GenerationAbortedError, safeGenerationError } from "@/lib/generation-diagnostics";
import { MAX_PROGRAM_BYTES } from "@/lib/program-stream";
import { createLLM, effectiveReasoning, resolveLLMConfig, type LLMConfig } from "@/lib/llm-client";

const requestSchema = z.object({
  reuseOnly: z.boolean().default(false),
  messages: z.tuple([z.object({
    id: z.uuid().optional(),
    role: z.literal("user"),
    parts: z.tuple([z.object({
      type: z.literal("text"),
      text: z.string().trim().min(1).max(MAX_QUESTION_LENGTH),
    })]),
  })]),
});

export const runtime = "nodejs";

export async function POST(request: Request) {
  const started = Date.now();
  if (!request.body || request.headers.get("content-type")?.split(";")[0] !== "application/json") {
    return Response.json({ error: "Expected a JSON request." }, { status: 415 });
  }

  let size = 0;
  let input: unknown;
  const body = request.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      size += chunk.byteLength;
      if (size > 32 * 1024) controller.error(new Error("Request too large."));
      else controller.enqueue(chunk);
    },
  }));
  try {
    input = await new Response(body).json();
  } catch {
    const tooLarge = size > 32 * 1024;
    return Response.json({ error: tooLarge ? "Request too large." : "Invalid JSON." }, { status: tooLarge ? 413 : 400 });
  }

  const result = requestSchema.safeParse(input);
  if (!result.success) {
    return Response.json({ error: "Send one question of 1–2000 characters." }, { status: 400 });
  }

  const question = result.data.messages[0].parts[0].text;
  const requestId = newDiagnosticId();
  let llm: LLMConfig | null = null;
  let configurationError: string | undefined;
  try { llm = resolveLLMConfig(); }
  catch (error) { configurationError = error instanceof Error ? error.message : "Invalid LLM configuration."; }
  const model = llm?.model;
  async function failed(evaluation: unknown, status = 422) {
    const diagnosticId = newDiagnosticId();
    const failureKind = reportKind(evaluation);
    const stored = await saveFailureReport({ id: diagnosticId, requestId, question, model: model ?? "unconfigured",
      mode: process.env.OPENUI_GENERATION_MODE?.trim() || "planned", registry: promptLibrary.id,
      reasoning: effectiveReasoning(llm), endpoint: llm?.baseURL,
      kind: failureKind, elapsedMs: Date.now() - started, evaluation,
      limits: { planMs: PLAN_TIMEOUT_MS, sceneMs: SCENE_TIMEOUT_MS, planTokens: PLAN_MAX_OUTPUT_TOKENS,
        sceneTokens: SCENE_MAX_OUTPUT_TOKENS, programBytes: MAX_PROGRAM_BYTES },
    });
    console.warn("Generation failed", { diagnosticId, requestId, kind: failureKind, stored });
    return Response.json({ error: "The explanation could not be completed.", code: "experiment_failed", diagnosticId, failureKind,
      ...(process.env.NODE_ENV === "development" && request.headers.get("x-experiment-evaluation") === "1" && { evaluation }) },
    { status, headers: { "Cache-Control": "no-store", "X-Request-Id": requestId } });
  }
  const setupFailure = (message: string) => ({ attempts: [{ stage: "scene", source: "", failure: message, kind: "internal" }], metrics: [] });
  let mode;
  try { mode = configuredGenerationMode(process.env.OPENUI_GENERATION_MODE); }
  catch { return failed(setupFailure("Invalid OPENUI_GENERATION_MODE: use planned or direct."), 503); }
  const id = result.data.messages[0].id ?? crypto.randomUUID();
  const client = cloudConfigured() ? await supabaseServer() : null;
  let reused: ReturnType<typeof validateSavedScene> = null;
  if (client) {
    try {
      const { data } = await client.rpc("ea_reusable", { q: questionKey(question), version: promptLibrary.id });
      if (data) reused = validateSavedScene(data);
      if (!reused?.contract) reused = null;
    } catch { /* Storage outages must not prevent a new explanation. */ }
  }
  if (result.data.reuseOnly && !reused) return Response.json({ error: "No reviewed explanation is available for this question.", code: "not_in_library" }, { status: 404 });
  if (!llm && !reused) {
    return failed(setupFailure(configurationError ?? "Set LLM_BASE_URL, LLM_API_KEY and LLM_MODEL to enable generation."), 503);
  }
  const evaluation = process.env.NODE_ENV === "development" && request.headers.get("x-experiment-evaluation") === "1";
  let resultExperiment;
  try {
    resultExperiment = reused ? {
    program: reused.program, contract: reused.contract!, followUps: reused.followUps,
    evaluation: undefined,
    } : await generateExperiment(question, createLLM(llm!), request.signal, mode);
  } catch (error) {
    const evaluation = error instanceof GenerationAbortedError ? error.evaluation : {
      attempts: [{ stage: "scene", source: "", failure: "Unexpected generation failure", kind: request.signal.aborted ? "cancelled" : "internal", error: safeGenerationError(error) }], metrics: [],
    };
    return failed(evaluation, request.signal.aborted ? 499 : 500);
  }
  if ("failure" in resultExperiment) {
    return failed(resultExperiment.evaluation);
  }
  let saved = false;
  if (client) {
    try {
      const { data: { user } } = await client.auth.getUser();
      if (user) {
        const title = serverParser.parse(resultExperiment.program).root?.props.title;
        await storeScene(client, { id, title: typeof title === "string" ? title.slice(0, 100) : question.slice(0, 100),
          question, program: resultExperiment.program, registry: promptLibrary.id, contract: resultExperiment.contract,
          followUps: resultExperiment.followUps }, {
          model, endpoint: llm?.baseURL, plan: "plan" in resultExperiment ? resultExperiment.plan : null,
          generationMode: mode, reusedFrom: reused?.id ?? null,
        });
        saved = true;
      }
    } catch { /* Save to account can retry without losing the valid scene. */ }
  }
  return createUIMessageStreamResponse({
    stream: createUIMessageStream({
      execute: ({ writer }) => {
        request.signal.throwIfAborted();
        if (evaluation && resultExperiment.evaluation) writer.write({ type: "data-evaluation", data: resultExperiment.evaluation });
        writer.write({ type: "data-persistence", data: { saved, reused: Boolean(reused) } });
        writer.write({ type: "data-experiment-check", data: resultExperiment.contract });
        if (resultExperiment.followUps)
          writer.write({ type: "data-follow-up-questions", data: resultExperiment.followUps });
        writer.write({ type: "text-start", id: "scene" });
        writer.write({ type: "text-delta", id: "scene", delta: resultExperiment.program });
        writer.write({ type: "text-end", id: "scene" });
        writer.write({ type: "finish", finishReason: "stop" });
      },
    }),
  });
}
