import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { generateSystemPrompt } from "@openuidev/lang-core";
import { generateText, streamText, type LanguageModel, type LanguageModelUsage } from "ai";
import { isStepMode, type ExperimentCheck } from "./experiment-check.ts";
import { experimentPlanPrompt, parseExperimentPlan, replanInstruction } from "./experiment-plan.ts";
import type { GenerationMode } from "./generation-mode.ts";
import { PLAN_MAX_OUTPUT_TOKENS, PLAN_TIMEOUT_MS, SCENE_MAX_OUTPUT_TOKENS, SCENE_TIMEOUT_MS } from "./limits.ts";
import { MAX_PROGRAM_BYTES } from "./program-stream.ts";
import { prepareExperiment } from "./program-validation.ts";
import { assembleSceneDraft, assembleShortAnswer, sceneDraftPrompt } from "./scene-draft.ts";
import { assembleStepDraft, stepDraftPrompt } from "./step-draft.ts";
import { promptOptions, promptLibrary, serverLibrary as library, serverParser as parser } from "./server-scene.ts";


async function generateDirectExperiment(question: string, model: LanguageModel, signal: AbortSignal) {
  const attempts: Array<{ stage: "scene"; source: string; failure: string }> = [];
  const metrics: Array<{ stage: "scene"; ms: number; finishReason: string;
    inputTokens: number | undefined; outputTokens: number | undefined;
    textTokens: number | undefined; reasoningTokens: number | undefined }> = [];
  const evaluation = () => ({ mode: "direct" as const, comparison: null, action: null, before: null, after: null,
    check: null, attempts, metrics, failures: attempts.map((a) => a.failure) });
  const contract: ExperimentCheck = { interaction: "direct", check: null };
  let source = "";
  try {
    signal.throwIfAborted();
    const limit = new AbortController();
    const encoder = new TextEncoder();
    let size = 0;
    const system = generateSystemPrompt({ library: promptLibrary, promptOptions: {
      ...promptOptions, preamble: await readFile(join(process.cwd(), "prompts", "system.md"), "utf8"),
    } });
    const started = Date.now();
    const streamed = streamText({ model, system, prompt: question, maxRetries: 0,
      maxOutputTokens: SCENE_MAX_OUTPUT_TOKENS,
      abortSignal: AbortSignal.any([signal, limit.signal, AbortSignal.timeout(SCENE_TIMEOUT_MS)]), onError: () => {},
      onChunk: ({ chunk }) => {
        if (chunk.type !== "text-delta") return;
        size += encoder.encode(chunk.text).byteLength;
        if (size > MAX_PROGRAM_BYTES) limit.abort();
      },
    });
    const [text, finishReason, usage] = await Promise.all([streamed.text, streamed.finishReason, streamed.usage]);
    source = text;
    metrics.push({ stage: "scene", ms: Date.now() - started, finishReason,
      inputTokens: usage.inputTokens, outputTokens: usage.outputTokens,
      textTokens: usage.outputTokenDetails.textTokens, reasoningTokens: usage.outputTokenDetails.reasoningTokens });
    if (finishReason !== "stop" || size > MAX_PROGRAM_BYTES) {
      attempts.push({ stage: "scene", source, failure: "the scene was cut short or exceeded its size limit" });
    } else {
      const checked = prepareExperiment(text, parser, library, contract);
      if ("failure" in checked) attempts.push({ stage: "scene", source, failure: checked.failure ?? "invalid OpenUI program" });
      else {
        signal.throwIfAborted();
        return { program: checked.program, contract, followUps: undefined, evaluation: evaluation() };
      }
    }
  } catch {
    signal.throwIfAborted();
    attempts.push({ stage: "scene", source, failure: "direct generation interrupted" });
  }
  return { failure: "The direct OpenUI response did not pass the technical checks.", evaluation: evaluation() };
}

export async function generateExperiment(question: string, model: LanguageModel, signal: AbortSignal, mode: GenerationMode = "planned") {
  if (mode === "direct") return generateDirectExperiment(question, model, signal);
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(PLAN_TIMEOUT_MS + SCENE_TIMEOUT_MS)]);
  const attempts: Array<{ stage: "plan" | "scene"; source: string; failure: string }> = [];
  const metrics: Array<{
    stage: "plan" | "scene"; ms: number; finishReason: string;
    inputTokens: number | undefined; outputTokens: number | undefined;
    textTokens: number | undefined; reasoningTokens: number | undefined;
  }> = [];
  const recordUsage = (stage: "plan" | "scene", started: number, finishReason: string, usage: LanguageModelUsage) => {
    metrics.push({
      stage, ms: Date.now() - started, finishReason,
      inputTokens: usage.inputTokens, outputTokens: usage.outputTokens,
      textTokens: usage.outputTokenDetails.textTokens, reasoningTokens: usage.outputTokenDetails.reasoningTokens,
    });
  };
  let plan: ReturnType<typeof parseExperimentPlan> = null;
  let interactive = false;
  const diagnostics = () => ({
    mode: "planned" as const,
    comparison: plan?.comparison ?? null, action: plan?.action ?? null,
    before: plan?.before ?? null, after: plan?.after ?? null, check: plan?.check ?? null,
    ...(plan && "actions" in plan && { actions: plan.actions, checks: plan.checks }),
    failures: attempts.map(({ failure }) => failure), attempts, metrics,
  });

  // Two different plans, at most one scene per plan, within one total time budget.
  for (let attempt = 0; attempt < 2; attempt++) {
    signal.throwIfAborted();
    if (deadline.aborted) break;
    let stage: "plan" | "scene" = "plan";
    let source = "";
    try {
      const previous: { experimentPlan: ReturnType<typeof parseExperimentPlan>; failure: string } | undefined =
        attempts.length ? { experimentPlan: plan, failure: attempts.at(-1)!.failure } : undefined;
      let started = Date.now();
      const planned: { text: string; finishReason: string; usage: LanguageModelUsage } = await generateText({
        model,
        system: previous ? `${experimentPlanPrompt}\n\n${replanInstruction}` : experimentPlanPrompt,
        prompt: previous ? JSON.stringify({ question, previous }) : question,
        abortSignal: AbortSignal.any([deadline, AbortSignal.timeout(PLAN_TIMEOUT_MS)]),
        maxRetries: 0,
        maxOutputTokens: PLAN_MAX_OUTPUT_TOKENS,
      });
      recordUsage("plan", started, planned.finishReason, planned.usage);
      source = planned.text;
      plan = planned.finishReason === "stop" ? parseExperimentPlan(source) : null;
      if (!plan) {
        attempts.push({ stage, source, failure: planned.finishReason === "stop" ? "invalid experiment plan" : "the plan was cut short" });
        continue;
      }
      if (interactive && plan.interaction === "none") {
        attempts.push({ stage, source, failure: "a failed interactive experiment must not be replaced by a static answer" });
        continue;
      }
      interactive ||= plan.interaction !== "none";
      const { followUps, ...scenePlan } = plan;
      const contract: ExperimentCheck = { interaction: plan.interaction, check: plan.check,
        ...("actions" in plan && { actions: plan.actions, checks: plan.checks }),
      };
      let program: string;
      if (plan.interaction === "none") {
        program = assembleShortAnswer(question, plan.takeaway, library);
      } else {
        stage = "scene";
        source = "";
        const stepMode = isStepMode(plan.interaction) ? plan.interaction : null;
        const system = stepMode ? stepDraftPrompt : plan.check || plan.interaction === "explore" ? sceneDraftPrompt : generateSystemPrompt({
          library: promptLibrary,
          promptOptions: { ...promptOptions, preamble: await readFile(join(process.cwd(), "prompts", "system.md"), "utf8") },
        });
        const limit = new AbortController();
        const encoder = new TextEncoder();
        let size = 0;
        started = Date.now();
        const streamed = streamText({
          model, system, prompt: JSON.stringify({ question, experimentPlan: scenePlan }),
          abortSignal: AbortSignal.any([deadline, limit.signal, AbortSignal.timeout(SCENE_TIMEOUT_MS)]),
          maxRetries: 0, maxOutputTokens: SCENE_MAX_OUTPUT_TOKENS, onError: () => {},
          onChunk: ({ chunk }) => {
            if (chunk.type !== "text-delta") return;
            size += encoder.encode(chunk.text).byteLength;
            if (size > MAX_PROGRAM_BYTES) limit.abort();
          },
        });
        const [text, finishReason, usage] = await Promise.all([streamed.text, streamed.finishReason, streamed.usage]);
        recordUsage("scene", started, finishReason, usage);
        source = text;
        const incomplete = finishReason === "length" && !text.trim()
          ? "the output token limit was reached before any scene text was returned; reasoning may have consumed the budget"
          : "the scene was cut short or exceeded its size limit";
        const assembled: { program: string } | { failure: string } =
          finishReason !== "stop" || size > MAX_PROGRAM_BYTES ? { failure: incomplete }
          : stepMode ? assembleStepDraft(text, library, stepMode, plan.takeaway)
            : plan.check || plan.interaction === "explore" ? assembleSceneDraft(text, library, contract, plan) : { program: text };
        if ("failure" in assembled) {
          attempts.push({ stage, source, failure: assembled.failure });
          continue;
        }
        program = assembled.program;
      }
      const checked = prepareExperiment(program, parser, library, contract);
      if ("failure" in checked) {
        attempts.push({ stage, source, failure: checked.failure ?? "invalid OpenUI program" });
        continue;
      }
      signal.throwIfAborted();
      return { program: checked.program, contract, followUps, plan, evaluation: diagnostics() };
    } catch {
      signal.throwIfAborted();
      attempts.push({ stage, source, failure: deadline.aborted ? "experiment time limit reached" : `${stage} generation interrupted` });
      return { failure: "The experiment could not be generated.", evaluation: diagnostics() };
    }
  }
  return { failure: "No experiment passed the technical checks.", evaluation: diagnostics() };
}
