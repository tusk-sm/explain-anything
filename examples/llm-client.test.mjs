import assert from "node:assert/strict";
import { test } from "node:test";
import { generateText, streamText } from "ai";
import { createLLM, effectiveReasoning, LLMConfigurationError, resolveLLMConfig } from "../src/lib/llm-client.ts";

const generic = (baseURL = "https://llm.example.test/custom/v1/") => ({
  LLM_BASE_URL: baseURL, LLM_API_KEY: "fixture-new-provider-key", LLM_MODEL: "fixture-model",
});
const legacy = { OPENROUTER_API_KEY: "fixture-legacy-key", OPENROUTER_MODEL: "provider/legacy-model", OPENROUTER_RENDER_REASONING: "low" };
function fixtureFetch() {
  const calls = [];
  const fetch = async (input, init) => {
    const body = JSON.parse(init.body);
    calls.push({ url: String(input), body, headers: new Headers(init.headers), signal: init.signal });
    const response = { id: "fixture-response", created: 1, model: body.model };
    const usage = { prompt_tokens: 10, completion_tokens: 3, total_tokens: 13 };
    if (!body.stream) return Response.json({ ...response, object: "chat.completion",
      choices: [{ index: 0, message: { role: "assistant", content: "Fixture answer" }, finish_reason: "stop" }], usage });
    const events = [
      { ...response, object: "chat.completion.chunk", choices: [{ index: 0, delta: { role: "assistant", content: "Fixture answer" }, finish_reason: null }] },
      { ...response, object: "chat.completion.chunk", choices: [{ index: 0, delta: {}, finish_reason: "stop" }], usage },
    ];
    return new Response(events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join("") + "data: [DONE]\n\n", { headers: { "content-type": "text/event-stream" } });
  };
  return { calls, fetch };
}

test("generic settings select one complete provider without mixing legacy credentials", () => {
  const config = resolveLLMConfig({ ...legacy, ...generic() });
  assert.equal(config.source, "generic");
  assert.equal(config.baseURL, "https://llm.example.test/custom/v1");
  assert.equal(config.apiKey, "fixture-new-provider-key");
  assert.equal(config.model, "fixture-model");
  assert.equal(effectiveReasoning(config), "provider-default");
  for (const partial of [{ LLM_BASE_URL: "https://different.example.test/v1" }, { LLM_API_KEY: "new-key" }, { LLM_MODEL: "new-model" }])
    assert.throws(() => resolveLLMConfig({ ...legacy, ...partial }), LLMConfigurationError);
});

test("existing OpenRouter env files retain endpoint and reasoning behavior", () => {
  const config = resolveLLMConfig(legacy);
  assert.equal(config.source, "legacy-openrouter");
  assert.equal(config.baseURL, "https://openrouter.ai/api/v1");
  assert.equal(config.model, legacy.OPENROUTER_MODEL);
  assert.equal(effectiveReasoning(config), "low");
  assert.deepEqual(resolveLLMConfig({ ...legacy, LLM_BASE_URL: " ", LLM_API_KEY: "", LLM_MODEL: "" }), config);
  assert.equal(resolveLLMConfig({}), null);
  assert.throws(() => resolveLLMConfig({ OPENROUTER_MODEL: "missing-key" }), LLMConfigurationError);
});

test("endpoint validation permits self-hosted HTTP and rejects complete methods and credential-bearing URLs", () => {
  assert.equal(resolveLLMConfig(generic("http://127.0.0.1:1234/v1")).baseURL, "http://127.0.0.1:1234/v1");
  for (const url of ["relative", "file:///private", "https://user:secret@example.test/v1", "https://example.test/v1?key=secret",
    "https://example.test/v1#fragment", "https://example.test/v1/chat/completions/", "https://api.anthropic.com/v1/messages"]) {
    assert.throws(() => resolveLLMConfig(generic(url)), (error) => {
      assert.ok(error instanceof LLMConfigurationError);
      assert.ok(!error.message.includes("secret"));
      return true;
    });
  }
  assert.throws(() => resolveLLMConfig({ ...generic(), LLM_RENDER_REASONING: "misspelled" }), LLMConfigurationError);
});

test("compatible endpoints receive standard non-streamed and SSE Chat Completions requests", async () => {
  const wire = fixtureFetch();
  const model = createLLM(resolveLLMConfig({ ...generic(), OPENROUTER_RENDER_REASONING: "low" }), wire.fetch);
  const signal = new AbortController().signal;
  assert.equal((await generateText({ model, prompt: "Plan fixture", abortSignal: signal, maxOutputTokens: 400, maxRetries: 0 })).text, "Fixture answer");
  const streamed = streamText({ model, prompt: "Scene fixture", abortSignal: signal, maxOutputTokens: 500, maxRetries: 0 });
  assert.equal(await streamed.text, "Fixture answer");
  assert.equal(await streamed.finishReason, "stop");
  assert.equal(wire.calls.length, 2);
  for (const call of wire.calls) {
    assert.equal(call.url, "https://llm.example.test/custom/v1/chat/completions");
    assert.equal(call.headers.get("authorization"), "Bearer fixture-new-provider-key");
    assert.equal(call.body.model, "fixture-model");
    assert.equal(call.body.reasoning, undefined);
    assert.equal(call.body.reasoning_effort, undefined);
    assert.ok(call.signal);
  }
});

test("OpenRouter reasoning stays scoped to its exact supported hostnames", async () => {
  for (const [url, openRouter] of [["https://openrouter.ai/api/v1", true], ["https://eu.openrouter.ai/api/v1", true],
    ["https://api.thesys.dev/v1/embed", false], ["https://openrouter.ai.example.test/v1", false]]) {
    const wire = fixtureFetch();
    const config = resolveLLMConfig(generic(url));
    assert.equal(config.openRouter, openRouter);
    const model = createLLM(config, wire.fetch);
    await generateText({ model, prompt: "Plan fixture", maxRetries: 0 });
    await streamText({ model, prompt: "Scene fixture", maxRetries: 0 }).text;
    assert.deepEqual(wire.calls[0].body.reasoning, openRouter ? { effort: "low", exclude: true } : undefined);
    assert.deepEqual(wire.calls[1].body.reasoning, openRouter ? { effort: "none", exclude: true } : undefined);
  }
  const wire = fixtureFetch();
  const model = createLLM(resolveLLMConfig({ ...generic("https://openrouter.ai/api/v1"), LLM_RENDER_REASONING: "low" }), wire.fetch);
  await streamText({ model, prompt: "Scene fixture", maxRetries: 0 }).text;
  assert.deepEqual(wire.calls[0].body.reasoning, { effort: "low", exclude: true });
});
