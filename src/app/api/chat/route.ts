import { createOpenAI } from "@ai-sdk/openai";
import { createUIMessageStream, createUIMessageStreamResponse } from "ai";
import { z } from "zod";
import { generateExperiment } from "@/lib/generate-experiment";
import { configuredGenerationMode } from "@/lib/generation-mode";
import { MAX_QUESTION_LENGTH } from "@/lib/limits";
import { cloudConfigured, supabaseServer } from "@/lib/supabase-server";
import { storeScene } from "@/lib/cloud-store";
import { promptLibrary, validateSavedScene, serverParser } from "@/lib/server-scene";
import { questionKey } from "@/lib/cloud-schema";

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
  let mode;
  try { mode = configuredGenerationMode(process.env.OPENUI_GENERATION_MODE); }
  catch { return Response.json({ error: "Invalid OPENUI_GENERATION_MODE: use planned or direct." }, { status: 503 }); }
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
  const apiKey = process.env.OPENROUTER_API_KEY?.trim();
  const model = process.env.OPENROUTER_MODEL?.trim();
  if ((!apiKey || !model) && !reused) {
    return Response.json({ error: "Live generation is not configured." }, { status: 503 });
  }

  const openrouter = createOpenAI({
    baseURL: "https://openrouter.ai/api/v1",
    apiKey: apiKey ?? "unused-for-reviewed-scene",
    fetch: (url, init) => {
      const body = JSON.parse(String(init?.body));
      const effort = body.stream && process.env.OPENROUTER_RENDER_REASONING !== "low" ? "none" : "low";
      return fetch(url, {
        ...init,
        body: JSON.stringify({ ...body, reasoning: { effort, exclude: true } }),
      });
    },
  });
  const evaluation = process.env.NODE_ENV === "development" && request.headers.get("x-experiment-evaluation") === "1";
  const resultExperiment = reused ? {
    program: reused.program, contract: reused.contract!, followUps: reused.followUps,
    evaluation: undefined,
  } : await generateExperiment(question, openrouter.chat(model!), request.signal, mode);
  if ("failure" in resultExperiment) {
    if (process.env.NODE_ENV === "development")
      console.info("Experiment generation failed", { failures: resultExperiment.evaluation.failures });
    return Response.json({
      error: resultExperiment.failure, code: "experiment_failed",
      ...(evaluation && { evaluation: resultExperiment.evaluation }),
    }, { status: 422 });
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
          model, plan: "plan" in resultExperiment ? resultExperiment.plan : null,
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
