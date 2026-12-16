import assert from "node:assert/strict";
import { test } from "node:test";
import { MockLanguageModelV4 } from "ai/test";
import { generateExperiment } from "../src/lib/generate-experiment.ts";
import { MAX_PROGRAM_BYTES } from "../src/lib/program-stream.ts";
import { PLAN_MAX_OUTPUT_TOKENS } from "../src/lib/limits.ts";
import { configuredGenerationMode } from "../src/lib/generation-mode.ts";

const usage = { inputTokens: { total: 10 }, outputTokens: { total: 101, text: 1, reasoning: 100 } };
const stop = { unified: "stop", raw: "stop" };
const plan = (check) => `root = ExperimentPlan(${JSON.stringify({
  takeaway: "A faster particle travels farther in the same time.", mechanism: "The same particle moves along a wire.",
  action: "Change the speed and compare the particle after one second.",
  before: "Shorter distance", after: "Longer distance", assumptions: "Constant speeds on the same straight track.",
  comparison: { prediction: "Double the speed, double the distance.", change: "Speed", fixed: "Starting point and elapsed time", observation: "Position after one second" },
  check,
})})`;
const timed = { interaction: "slider", from: 10, to: 20, property: "x", direction: "increase", atTime: 1 };
const scene = `root = SceneDraft({title:"Flow",topic:"physics",sceneTitle:"Moving particle",controlLabel:"Speed",resetLabel:"Reset",objects:[],effect:{kind:"circle",x:60+$input*$t,y:100,r:5},handle:"none",duration:2,unit:"s",speed:1,caption:"Compare the same particle after one second."})`;
const generation = (text) => ({ content: [{ type: "text", text }], finishReason: stop, usage, warnings: [] });
const streamed = (text, finishReason = stop) => ({
  stream: new ReadableStream({
    start(controller) {
      for (const event of [
        { type: "stream-start", warnings: [] }, { type: "text-start", id: "scene" },
        { type: "text-delta", id: "scene", delta: text }, { type: "text-end", id: "scene" },
        { type: "finish", finishReason, usage },
      ]) controller.enqueue(event);
      controller.close();
    },
  }),
});
const signal = () => new AbortController().signal;

test("server generation configuration defaults to planning and rejects misspelled modes", () => {
  for (const value of [undefined, "", "  "]) assert.equal(configuredGenerationMode(value), "planned");
  assert.equal(configuredGenerationMode(" planned "), "planned");
  assert.equal(configuredGenerationMode("direct"), "direct");
  for (const value of ["automatic", "DIRECT", "false"]) assert.throws(() => configuredGenerationMode(value));
});

const directProgram = `root = Experiment("Stretch a spring", "physics", [scene, reset])
$t = 0
$x = 120
scene = LiveScene("Move the load", [{kind:"rect",x:20,y:80,w:10,h:80,fill:true},{kind:"path",points:@Wave(30,120,$x-30,6,24,0)},{kind:"circle",x:$x,y:120,r:12,fill:true,color:"orange",label:"Move the load",dragX:"$x",dragXMin:60,dragXMax:240}], $t, 2, "s", 1, "Drag the mass to stretch the spring. Schematic, mass held at rest.", null, false)
reset = ResetButton("Reset", @Reset($t, $x))`;

test("direct mode sends the question straight to one OpenUI call with no planning", async () => {
  const model = new MockLanguageModelV4({ doStream: streamed(directProgram) });
  const question = "Why is a stretched spring harder to hold?";
  const result = await generateExperiment(question, model, signal(), "direct");
  assert.ok(result.program, result.failure);
  assert.deepEqual(result.contract, { interaction: "direct", check: null });
  assert.equal(model.doGenerateCalls.length, 0);
  assert.equal(model.doStreamCalls.length, 1);
  assert.equal(model.doStreamCalls[0].prompt.at(-1).content[0].text, question);
  assert.equal(result.evaluation.mode, "direct");
  assert.deepEqual(result.evaluation.metrics.map(m => m.stage), ["scene"]);
});

test("direct mode rejects invalid OpenUI and never invokes the planner to repair it", async () => {
  for (const program of [
    'root = Experiment("Unsafe", "neutral", [Unknown("<script>bad()</script>")])',
    scene,
    directProgram.replace('r:12', 'r:-1'),
    directProgram.replace('dragX:"$x"', 'dragX:"$undeclared"'),
    directProgram.replace('2, "s", 1', '0, "s", 1'),
  ]) {
    const model = new MockLanguageModelV4({ doStream: streamed(program) });
    const result = await generateExperiment("Explain the spring.", model, signal(), "direct");
    assert.ok(result.failure, program);
    assert.equal(result.program, undefined);
    assert.equal(model.doGenerateCalls.length, 0);
    assert.equal(model.doStreamCalls.length, 1);
  }
});

test("a truncated or oversized direct response cannot be committed", async () => {
  for (const [program, reason] of [[directProgram, { unified: "length", raw: "length" }], ["x".repeat(MAX_PROGRAM_BYTES + 1), stop]]) {
    const model = new MockLanguageModelV4({ doStream: streamed(program, reason) });
    const result = await generateExperiment("Explain the spring.", model, signal(), "direct");
    assert.ok(result.failure);
    assert.equal(result.program, undefined);
    assert.equal(model.doGenerateCalls.length, 0);
    assert.equal(model.doStreamCalls.length, 1);
  }
});

test("cancelling direct generation before it starts makes no model request", async () => {
  const model = new MockLanguageModelV4({ doStream: streamed(directProgram) });
  const controller = new AbortController(); controller.abort();
  await assert.rejects(generateExperiment("Explain.", model, controller.signal, "direct"), { name: "AbortError" });
  assert.equal(model.doGenerateCalls.length + model.doStreamCalls.length, 0);
});

test("a failed scene triggers a new plan and can change the observation rather than replay the broken contract", async () => {
  const wrong = { ...timed, property: "length", atTime: undefined };
  const model = new MockLanguageModelV4({
    doGenerate: [generation(plan(wrong)), generation(plan(timed))],
    doStream: [streamed(scene), streamed(scene)],
  });
  const result = await generateExperiment("How does flow speed matter?", model, signal());
  assert.ok(result.program, result.failure);
  assert.equal(result.contract.check.atTime, 1);
  assert.equal(result.contract.check.property, "x");
  assert.equal(model.doGenerateCalls.length, 2);
  assert.equal(model.doStreamCalls.length, 2);
  assert.ok(model.doStreamCalls.every((call) => call.maxOutputTokens === 32_000));
  assert.ok(model.doGenerateCalls.every((call) => call.maxOutputTokens === PLAN_MAX_OUTPUT_TOKENS));
  assert.deepEqual(result.evaluation.metrics.map(({ stage }) => stage), ["plan", "scene", "plan", "scene"]);
  for (const metric of result.evaluation.metrics) {
    assert.equal(metric.inputTokens, 10);
    assert.equal(metric.outputTokens, 101);
    assert.equal(metric.reasoningTokens, 100);
    assert.equal(metric.textTokens, 1);
    assert.equal(metric.finishReason, "stop");
    assert.ok(metric.ms >= 0);
  }
  const retry = JSON.parse(model.doGenerateCalls[1].prompt.at(-1).content[0].text);
  assert.equal(retry.previous.experimentPlan.check.property, "length");
  assert.match(retry.previous.failure, /measurable length/);
  assert.equal(result.evaluation.attempts[0].source, scene);
  assert.equal(result.evaluation.attempts[0].stage, "scene");
});

test("two invalid scenes fail explicitly and never return a substitute text program", async () => {
  const model = new MockLanguageModelV4({
    doGenerate: [generation(plan(timed)), generation(plan(timed))],
    doStream: [streamed(scene.replace("60+$input*$t", "60")), streamed(scene.replace("60+$input*$t", "60"))],
  });
  const result = await generateExperiment("Explain motion.", model, signal());
  assert.ok(result.failure);
  assert.equal(result.program, undefined);
  assert.equal(result.contract, undefined);
  assert.equal(result.evaluation.attempts.length, 2);
  assert.equal(model.doGenerateCalls.length, 2);
  assert.equal(model.doStreamCalls.length, 2);
});

test("an invalid plan is retried instead of treating its takeaway as a successful answer", async () => {
  const model = new MockLanguageModelV4({
    doGenerate: [generation(plan({ ...timed, interaction: "unknown" })), generation(plan(timed))],
    doStream: streamed(scene),
  });
  const result = await generateExperiment("Explain motion.", model, signal());
  assert.ok(result.program, result.failure);
  assert.equal(result.evaluation.attempts[0].stage, "plan");
  assert.equal(model.doStreamCalls.length, 1);
});

test("replanning can change the scene format and assemble the new format with its own contract", async () => {
  const sequence = `root = StepDraft(${JSON.stringify({
    title: "Eliminate candidates", topic: "technology",
    scene: { title: "Search interval", caption: "Crossed-out values are excluded.",
      model: { kind: "sequence", lanes: ["Candidates"], frames: [
        { title: "Before", detail: "Two candidates remain.", rows: [[{ value: "1" }, { value: "3" }]] },
        { title: "After", detail: "Only the larger value remains.", rows: [[{ value: "1", muted: true }, { value: "3" }]] },
      ] } },
  })})`;
  const model = new MockLanguageModelV4({
    doGenerate: [generation(plan(timed)), generation(plan("sequence"))],
    doStream: [streamed("invalid numeric draft"), streamed(sequence)],
  });
  const result = await generateExperiment("How are candidates eliminated?", model, signal());
  assert.ok(result.program, result.failure);
  assert.deepEqual(result.contract, { interaction: "sequence", check: null });
  assert.match(result.program, /StepScene/);
  assert.doesNotMatch(result.program, /LiveScene/);
});

test("replanning cannot hide an interactive failure behind a static answer", async () => {
  const model = new MockLanguageModelV4({
    doGenerate: [generation(plan(timed)), generation(plan("none"))],
    doStream: streamed("not a scene"),
  });
  const result = await generateExperiment("Explain motion.", model, signal());
  assert.ok(result.failure);
  assert.equal(result.program, undefined);
  assert.match(result.evaluation.failures.at(-1), /must not be replaced by a static answer/);
});

test("an empty output-limit response is diagnosed rather than accepted as a scene", async () => {
  const model = new MockLanguageModelV4({
    doGenerate: [generation(plan(timed)), generation(plan(timed))],
    doStream: [streamed("", { unified: "length", raw: "length" }), streamed("", { unified: "length", raw: "length" })],
  });
  const result = await generateExperiment("Explain motion.", model, signal());
  assert.ok(result.failure);
  assert.equal(result.program, undefined);
  assert.ok(result.evaluation.failures.every((failure) => failure.includes("before any scene text was returned")));
  assert.equal(model.doGenerateCalls.length, 2);
  assert.equal(model.doStreamCalls.length, 2);
});

test("an intentionally factual answer does not need a fabricated interaction", async () => {
  const model = new MockLanguageModelV4({ doGenerate: generation(plan("none")) });
  const result = await generateExperiment("A factual question.", model, signal());
  assert.ok(result.program, result.failure);
  assert.deepEqual(result.contract, { interaction: "none", check: null });
  assert.equal(model.doStreamCalls.length, 0);
});

test("follow-up suggestions use the existing plan call without changing the scene prompt or adding model requests", async () => {
  const questions = ["How does friction affect the motion of a particle?", "What changes when a particle starts from a different position?"];
  const model = new MockLanguageModelV4({
    doGenerate: generation(plan(timed).replace("{", `{"followUps":${JSON.stringify(questions)},`)),
    doStream: streamed(scene),
  });
  const result = await generateExperiment("Explain motion.", model, signal());
  assert.ok(result.program, result.failure);
  assert.deepEqual(result.followUps, questions);
  assert.equal(model.doGenerateCalls.length, 1);
  assert.equal(model.doStreamCalls.length, 1);
  assert.equal(JSON.parse(model.doStreamCalls[0].prompt.at(-1).content[0].text).experimentPlan.followUps, undefined);
});

test("cancellation never starts a replan and output limits never commit an oversized scene", async () => {
  const controller = new AbortController();
  controller.abort();
  const unused = new MockLanguageModelV4();
  await assert.rejects(generateExperiment("Motion", unused, controller.signal), { name: "AbortError" });
  assert.equal(unused.doGenerateCalls.length, 0);
  const midflight = new AbortController();
  const interrupted = new MockLanguageModelV4({
    doGenerate: async () => {
      midflight.abort();
      return generation(plan(timed));
    },
    doStream: streamed(scene),
  });
  await assert.rejects(generateExperiment("Motion", interrupted, midflight.signal), { name: "AbortError" });
  assert.equal(interrupted.doGenerateCalls.length, 1);
  assert.equal(interrupted.doStreamCalls.length, 0);
  const oversized = new MockLanguageModelV4({
    doGenerate: [generation(plan(timed)), generation(plan(timed))],
    doStream: [streamed("x".repeat(MAX_PROGRAM_BYTES + 1)), streamed("x".repeat(MAX_PROGRAM_BYTES + 1))],
  });
  const result = await generateExperiment("Motion", oversized, signal());
  assert.ok(result.failure);
  assert.equal(result.program, undefined);
  assert.ok(oversized.doStreamCalls.length <= 2);
});
