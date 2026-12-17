import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, readdir, rm, stat, writeFile, utimes } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { MockLanguageModelV4 } from "ai/test";
import { generateExperiment } from "../src/lib/generate-experiment.ts";
import { newDiagnosticId, reportKind, saveFailureReport } from "../src/lib/diagnostic-store.ts";
import { GenerationAbortedError, safeGenerationError } from "../src/lib/generation-diagnostics.ts";
import { readGenerationFailure } from "../src/lib/generation-failure.ts";

const usage = { inputTokens: { total: 15 }, outputTokens: { total: 23, text: 20, reasoning: 3 } };
const streamed = (text, reason = "stop", error) => ({ stream: new ReadableStream({ start(controller) {
  for (const event of [
    { type: "stream-start", warnings: [] }, { type: "text-start", id: "scene" },
    { type: "text-delta", id: "scene", delta: text },
    ...(error ? [{ type: "error", error }] : []),
    { type: "text-end", id: "scene" }, { type: "finish", finishReason: { unified: reason, raw: reason }, usage },
  ]) controller.enqueue(event);
  controller.close();
} }) });
const report = (id = newDiagnosticId()) => ({ id, requestId: randomUUID(), question: "Why does a circuit need a closed path?",
  model: "test-model", mode: "direct", registry: "test-registry", kind: "validation", elapsedMs: 42, reasoning: "low",
  limits: { planMs: 45000, sceneMs: 120000, planTokens: 8000, sceneTokens: 32000, programBytes: 131072 },
  evaluation: { attempts: [{ stage: "scene", source: 'root = Unknown("test")', failure: "unknown component", kind: "validation" }],
    metrics: [{ stage: "scene", ms: 42, finishReason: "stop", inputTokens: 15, outputTokens: 23 }] },
});

test("failed direct generation retains the rejected program, concrete parser errors, and usage without another model call", async () => {
  const text = 'root = Unknown("electricity")';
  const model = new MockLanguageModelV4({ doStream: streamed(text) });
  const result = await generateExperiment("How does current work?", model, new AbortController().signal, "direct");
  assert.ok(result.failure);
  assert.equal(result.evaluation.attempts[0].source, text);
  assert.equal(result.evaluation.attempts[0].kind, "validation");
  assert.ok(result.evaluation.attempts[0].details.length);
  assert.equal(result.evaluation.metrics[0].inputTokens, 15);
  assert.equal(result.evaluation.metrics[0].reasoningTokens, 3);
  assert.equal(model.doStreamCalls.length, 1);
  assert.equal(model.doGenerateCalls.length, 0);
});

test("truncation and provider failures are distinguishable and retain partial output", async () => {
  for (const [reason, error, expected] of [
    ["length", undefined, "truncated"],
    ["error", Object.assign(new Error("Provider temporarily unavailable"), { statusCode: 503 }), "provider"],
  ]) {
    const model = new MockLanguageModelV4({ doStream: streamed('root = Experiment("partial', reason, error) });
    const result = await generateExperiment("Explain current", model, new AbortController().signal, "direct");
    assert.ok(result.failure);
    assert.equal(reportKind(result.evaluation), expected);
    assert.ok(result.evaluation.attempts[0].source.startsWith("root ="));
    if (error) assert.equal(result.evaluation.attempts[0].error.statusCode, 503);
    assert.equal(model.doStreamCalls.length, 1);
  }
});

test("client cancellation keeps its classification and does not become a validation error", async () => {
  const controller = new AbortController(); controller.abort();
  const model = new MockLanguageModelV4({ doStream: streamed("unused") });
  await assert.rejects(generateExperiment("Explain current", model, controller.signal, "direct"), (error) => {
    assert.ok(error instanceof GenerationAbortedError);
    assert.equal(error.name, "AbortError");
    assert.equal(reportKind(error.evaluation), "cancelled");
    return true;
  });
  assert.equal(model.doStreamCalls.length, 0);
});

test("diagnostics are private JSON with fingerprints, redacted secrets, bounded retention, and no public retrieval", async () => {
  const directory = await mkdtemp(join(tmpdir(), "ea-diagnostics-"));
  const prior = process.env.LLM_API_KEY;
  const secret = "custom-provider-diagnostic-private-fixture-123456";
  process.env.LLM_API_KEY = secret;
  try {
    const old = join(directory, `${randomUUID()}.json`);
    await writeFile(old, "{}");
    await utimes(old, new Date(0), new Date(0));
    const data = report();
    data.evaluation.attempts[0].source += ` ${secret}`;
    assert.equal(await saveFailureReport(data, directory), true);
    const raw = await readFile(join(directory, `${data.id}.json`), "utf8");
    assert.ok(!raw.includes(secret));
    const saved = JSON.parse(raw);
    assert.equal(saved.question, data.question);
    assert.equal(saved.evaluation.metrics[0].outputTokens, 23);
    assert.match(saved.versions["prompts/system.md"], /^[a-f0-9]{64}$/);
    assert.equal((await readdir(directory)).length, 1);
    if (process.platform !== "win32") {
      assert.equal((await stat(directory)).mode & 0o777, 0o700);
      assert.equal((await stat(join(directory, `${data.id}.json`))).mode & 0o777, 0o600);
    }
    assert.equal(await saveFailureReport({ ...data, id: "../../escape" }, directory), false);
    assert.equal(await saveFailureReport(data, directory), false, "must not overwrite a report");
    assert.equal(await saveFailureReport(report(), join(directory, `${data.id}.json`)), false, "storage failure must not throw");
  } finally {
    if (prior === undefined) delete process.env.LLM_API_KEY; else process.env.LLM_API_KEY = prior;
    await rm(directory, { recursive: true, force: true });
  }
});

test("provider exceptions expose only a bounded safe summary", () => {
  const safe = safeGenerationError({ name: "APICallError", message: "Bearer token-secret", statusCode: 429,
    requestHeaders: { authorization: "hidden" }, requestBodyValues: { prompt: "hidden" }, responseBody: "hidden" });
  assert.equal(safe.statusCode, 429);
  assert.ok(!JSON.stringify(safe).includes("token-secret"));
  assert.ok(!JSON.stringify(safe).includes("hidden"));
});

test("the UI accepts only validated error references and maps categories to useful messages", () => {
  const id = randomUUID();
  assert.equal(readGenerationFailure(JSON.stringify({ diagnosticId: id, failureKind: "timeout" })).diagnosticId, id);
  assert.match(readGenerationFailure({ diagnosticId: id, failureKind: "provider" }).message, /model service/);
  assert.equal(readGenerationFailure({ diagnosticId: "<script>", failureKind: "validation" }), null);
  assert.equal(readGenerationFailure({ diagnosticId: id, failureKind: "unsupported" }), null);
  assert.equal(readGenerationFailure("bad JSON"), null);
});
