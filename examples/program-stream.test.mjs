import assert from "node:assert/strict";
import { test } from "node:test";
import { createUIMessageStreamResponse, DefaultChatTransport } from "ai";
import { MAX_PROGRAM_BYTES, readProgramStream } from "../src/lib/program-stream.ts";

const delta = (text) => ({ type: "text-delta", id: "poc", delta: text });
const finish = (reason) => ({ type: "finish", finishReason: reason });

function readMockResponse(source, signal, onPartial, onCheck, onFollowUps) {
  const transport = new DefaultChatTransport({
    fetch: async () => createUIMessageStreamResponse({ stream: source }),
  });
  return transport.sendMessages({
    trigger: "submit-message",
    chatId: "poc",
    messages: [{ id: "poc", role: "user", parts: [{ type: "text", text: "Explain motion." }] }],
    abortSignal: signal,
  }).then((stream) => readProgramStream(stream, signal, onPartial, onCheck, onFollowUps));
}

function chunks(...values) {
  return new ReadableStream({
    start(writer) {
      for (const chunk of values) writer.enqueue(chunk);
      writer.close();
    },
  });
}

test("the scene check travels as validated data separate from the program", async () => {
  const signal = new AbortController().signal;
  const data = { interaction: "click", check: { state: "$on", from: 0, to: 1, property: "opacity", direction: "increase" } };
  const event = { type: "data-experiment-check", data };
  const received = [];
  assert.equal(await readMockResponse(chunks(event, delta("program"), finish("stop")), signal, undefined,
    (contract) => received.push(contract)), "program");
  assert.deepEqual(received, [data]);
  const fallback = { type: "data-experiment-check", data: { interaction: "none", check: null, fallback: true } };
  assert.equal(await readMockResponse(chunks(fallback, delta("answer"), finish("stop")), signal, undefined,
    (contract) => received.push(contract)), "answer");
  assert.deepEqual(received.at(-1), fallback.data);
  await assert.rejects(readMockResponse(chunks(event, event, finish("stop")), signal), /Invalid experiment check/);
  await assert.rejects(readMockResponse(chunks({ ...event, data: { ...data, fallback: true } }, finish("stop")), signal),
    /Invalid experiment check/);
  await assert.rejects(readMockResponse(chunks({ ...event, data: { interaction: "click", check: null } }, finish("stop")), signal),
    /Invalid experiment check/);
});

test("a partial program reaches the caller before a successful finish", { timeout: 3000 }, async () => {
  let writer;
  const source = new ReadableStream({ start: (controller) => { writer = controller; } });
  const first = 'root = Experiment("Motion", "physics", [text])\n';
  const last = 'text = Note("Try changing the speed.")';
  const read = readMockResponse(source, new AbortController().signal, (partial) => {
    if (partial !== first) return;
    writer.enqueue(delta(last));
    writer.enqueue(finish("stop"));
    writer.close();
  });
  writer.enqueue(delta(first));
  assert.equal(await read, first + last);
});

test("optional follow-ups are bounded, validated and cannot overwrite earlier suggestions or discard the scene", async () => {
  const questions = ["How does pressure change the boiling temperature of water?", "Why does food cook more slowly at high altitude?"];
  const received = [];
  const result = await readMockResponse(chunks(
    { type: "data-follow-up-questions", data: ["too short"] },
    { type: "data-follow-up-questions", data: questions },
    { type: "data-follow-up-questions", data: ["A different question about water?", "A different question about pressure?"] },
    delta("program"), finish("stop"),
  ), new AbortController().signal, undefined, undefined, (followUps) => received.push(followUps));
  assert.equal(result, "program");
  assert.deepEqual(received, [questions]);
});

test("EOF or an output-limit finish never commit even a complete-looking program", async () => {
  const signal = new AbortController().signal;
  const body = delta('root = Experiment("Motion", "physics", [Note("Try it.")])');
  assert.equal(await readMockResponse(chunks(body), signal), null);
  assert.equal(await readMockResponse(chunks(body, finish("length")), signal), null);
});

test("cancelling an active read also cancels the mock response body", { timeout: 3000 }, async () => {
  const controller = new AbortController();
  const cancelled = Promise.withResolvers();
  const source = new ReadableStream({
    start(writer) { writer.enqueue(delta("partial")); },
    cancel() { cancelled.resolve(); },
  });
  const partials = [];
  const read = readMockResponse(source, controller.signal, (partial) => {
    partials.push(partial);
    setTimeout(() => controller.abort(), 0);
  });
  await assert.rejects(read, { name: "AbortError" });
  await cancelled.promise;
  assert.deepEqual(partials, ["partial"]);
});

test("the output cap counts UTF-8 bytes across deltas and rejects overflow", async () => {
  const signal = new AbortController().signal;
  const prefix = "\u00e9".repeat(MAX_PROGRAM_BYTES / 2);
  const partials = [];
  await assert.rejects(
    readMockResponse(chunks(delta(prefix), delta("x"), finish("stop")), signal, (partial) => partials.push(partial)),
    /Program too large/,
  );
  assert.deepEqual(partials.map((partial) => partial.length), [prefix.length]);
});
