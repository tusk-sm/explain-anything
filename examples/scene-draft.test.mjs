import assert from "node:assert/strict";
import { test } from "node:test";
import { createLibrary, createParser, defineComponent } from "@openuidev/lang-core";
import { z } from "zod";
import spec from "../src/generated/spec.json" with { type: "json" };
import { mathFunctions } from "../src/lib/model-functions.ts";
import { prepareExperiment } from "../src/lib/program-validation.ts";
import { assembleSceneDraft, assembleShortAnswer } from "../src/lib/scene-draft.ts";
import { assembleStepDraft } from "../src/lib/step-draft.ts";
import { stepHeading } from "../src/lib/step-scene.ts";

const library = createLibrary({
  root: spec.root,
  components: Object.keys(spec.components).map((name) =>
    defineComponent({
      name, description: name,
      props: z.looseObject(Object.fromEntries(Object.keys(spec.schema.$defs[name].properties).map((key) => [key, z.unknown()]))),
      component: () => null,
    })),
  functions: mathFunctions,
});
const parser = createParser(spec.schema, spec.root);
const copy = { takeaway: "The visible effect changes with the handle.", action: "Move the handle.", before: "Before", after: "After" };
const drag = { interaction: "dragX", check: { state: "$input", from: 50, to: 80, property: "length", direction: "increase" } };
const draft = `root = SceneDraft({title:"Test",topic:"physics",sceneTitle:"Scene",controlLabel:"Handle",resetLabel:"Reset",objects:[{kind:"circle",x:20,y:20,r:8,observe:true}],effect:{kind:"line",x1:20,y1:60,x2:20+$input,y2:60},handle:{kind:"circle",x:120,y:140,r:5,dragX:"$wrong",dragXMin:0,dragXMax:100},duration:2,unit:"s",speed:1,caption:"Move the circle."})
$input = 120`;

test("the compiler owns the default, handle, bounds and measured shape", () => {
  const assembled = assembleSceneDraft(draft, library, drag, copy);
  assert.ok(assembled.program, assembled.failure);
  const checked = prepareExperiment(assembled.program, parser, library, drag);
  assert.ok(checked.rendered, checked.failure);
  assert.equal(checked.rendered.root.props.blocks[0].props.text, copy.takeaway);
  assert.equal(checked.rendered.stateDeclarations.$input, 50);
  const scene = checked.rendered.root.props.blocks.find((block) => block.typeName === "LiveScene");
  assert.deepEqual(scene.props.objects.map((object) => Boolean(object.observe)), [false, true, false]);
  const handle = scene.props.objects[2];
  assert.deepEqual(handle.x, { k: "StateRef", n: "$input" });
  assert.deepEqual([handle.dragX, handle.dragXMin, handle.dragXMax], ["$input", 50, 80]);
  assert.equal(handle.label, "Handle");
  assert.ok(!checked.rendered.root.props.blocks.some((block) => ["Slider", "Choice"].includes(block.typeName)), "drag is controlled on the object itself");
  assert.match(assembled.program, /ResetButton\("Reset", @Reset\(\$t\)\)/);
});

test("the compiler leaves the effect formula independent of the planned direction", () => {
  const assembled = assembleSceneDraft(draft.replace("20+$input", "80"), library, drag, copy);
  assert.ok(assembled.program, assembled.failure);
  assert.match(prepareExperiment(assembled.program, parser, library, drag).failure, /expected visible change is missing/);
});

test("a click compiles to a reversible gesture and restarting time preserves the switch", () => {
  const click = { interaction: "click", check: { state: "$input", from: 0, to: 1, property: "opacity", direction: "increase" } };
  const source = `root = SceneDraft({title:"Test",topic:"technology",sceneTitle:"Scene",controlLabel:"Switch",resetLabel:"Reset",objects:[],effect:{kind:"circle",x:65,y:65,r:10,opacity:$input},handle:{kind:"rect",x:100,y:120,w:30,h:30},duration:2,unit:"s",speed:1,caption:"Move the switch."})`;
  const assembled = assembleSceneDraft(source, library, click, copy);
  assert.ok(assembled.program, assembled.failure);
  const checked = prepareExperiment(assembled.program, parser, library, click);
  assert.ok(checked.rendered, checked.failure);
  assert.match(assembled.program, /click: "\$input", clickValue: \$input == 0 \? 1 : 0/);
  assert.ok(!checked.rendered.root.props.blocks.some((block) => ["Slider", "Choice"].includes(block.typeName)), "click has no duplicate external switch");
  assert.match(assembled.program, /ResetButton\("Reset", @Reset\(\$t\)\)/);
  assert.doesNotMatch(assembled.program, /@Reset\(\$t, \$input\)/);
});

test("the compiler extends the timeline to the planned comparison point", () => {
  const timeline = { interaction: "timeline", check: { state: "$t", from: 0, to: 4, property: "length", direction: "increase" } };
  const source = draft.replace("20+$input", "20+$t*10");
  const assembled = assembleSceneDraft(source, library, timeline, copy);
  assert.ok(assembled.program, assembled.failure);
  const checked = prepareExperiment(assembled.program, parser, library, timeline);
  assert.ok(checked.rendered, checked.failure);
  assert.equal(checked.rendered.root.props.blocks.find((block) => block.typeName === "LiveScene").props.duration, 4);
});

test("a changed speed is compared at the same elapsed time, not the identical starting frame", () => {
  const contract = { interaction: "slider", check: {
    state: "$input", from: 10, to: 20, property: "x", direction: "increase", atTime: 1,
  } };
  const source = `root = SceneDraft({title:"Flow",topic:"physics",sceneTitle:"Moving particle",controlLabel:"Speed",resetLabel:"Reset",objects:[],effect:{kind:"circle",x:60+$input*$t,y:100,r:5},handle:"none",duration:2,unit:"s",speed:1,caption:"Compare the position after one second."})`;
  const assembled = assembleSceneDraft(source, library, contract, copy);
  assert.ok(assembled.program, assembled.failure);
  assert.ok(prepareExperiment(assembled.program, parser, library, contract).rendered);
  assert.match(assembled.program, /ResetButton\("Reset", @Reset\(\$t\)\)/);
  assert.match(prepareExperiment(assembled.program, parser, library, {
    ...contract, check: { ...contract.check, atTime: undefined },
  }).failure, /change is missing/);
  assert.match(prepareExperiment(assembled.program, parser, library, {
    ...contract, check: { ...contract.check, direction: "decrease" },
  }).failure, /change is missing/);
  for (const atTime of [2, 3]) {
    assert.match(prepareExperiment(assembled.program, parser, library, {
      ...contract, check: { ...contract.check, atTime },
    }).failure, /atTime must be before the clock loops/);
  }
  const shorter = assembleSceneDraft(source.replace("duration:2", "duration:2.5-$input/10"), library, contract, copy);
  assert.ok(shorter.program);
  assert.match(prepareExperiment(shorter.program, parser, library, contract).failure, /before the clock loops at/);
  const broken = assembleSceneDraft(source.replace("r:5", "r:5-20*$t"), library, contract, copy);
  assert.ok(broken.program);
  assert.match(prepareExperiment(broken.program, parser, library, contract).failure, /observation time/);
});

test("playback checks each parameter setting's actual duration, not an unreachable or incomplete clock range", () => {
  const contract = { interaction: "slider", check: {
    state: "$input", from: 1, to: 2, property: "x", direction: "increase",
  } };
  const source = (duration, radius) => `root = SceneDraft({title:"Timing",topic:"physics",sceneTitle:"Track",controlLabel:"Parameter",resetLabel:"Reset",objects:[],effect:{kind:"circle",x:20+10*$input,y:100,r:${radius}},handle:"none",duration:${duration},unit:"s",speed:1,caption:"Follow the marked body."})`;
  const shorter = assembleSceneDraft(source("3-$input", "$t > 3-$input ? -1 : 5"), library, contract, copy);
  assert.ok(shorter.program, shorter.failure);
  assert.ok(prepareExperiment(shorter.program, parser, library, contract).rendered);
  const longer = assembleSceneDraft(source("$input", "$t > 1.25 ? -1 : 5"), library, contract, copy);
  assert.ok(longer.program, longer.failure);
  assert.match(prepareExperiment(longer.program, parser, library, contract).failure, /invalid scene during playback/);
});

test("an intentional factual answer has no scene or controls", () => {
  const question = 'What does "lift" mean?\n' + "abc ".repeat(35);
  const answer = 'Lift is the part of the aerodynamic force perpendicular to the airflow.';
  const program = assembleShortAnswer(question, answer, library);
  const result = prepareExperiment(program, parser, library, { interaction: "none", check: null });
  assert.ok(result.rendered, result.failure);
  assert.equal(result.rendered.root.props.title.length, 100);
  const blocks = result.rendered.root.props.blocks;
  assert.deepEqual(blocks.map((block) => block.typeName), ["Note"]);
  assert.equal(blocks[0].props.text, answer);
});

test("an event comparison measures the first appearance from a shared start", () => {
  const event = { interaction: "click", check: { state: "$input", from: 0, to: 1, property: "onsetTime", direction: "decrease" } };
  const source = `root = SceneDraft({title:"Time to boil",topic:"physics",sceneTitle:"Heating and boiling",controlLabel:"Change pressure",resetLabel:"Restart heating",objects:[],effect:{kind:"circle",x:65,y:65,r:10,opacity:$t >= 4 - 2*$input ? 1 : 0},handle:{kind:"rect",x:100,y:120,w:30,h:30},duration:6,unit:"s",speed:1,caption:"Compare when the bubble appears."})`;
  const assembled = assembleSceneDraft(source, library, event, copy);
  assert.ok(assembled.program, assembled.failure);
  assert.ok(prepareExperiment(assembled.program, parser, library, event).rendered);
  assert.match(assembled.program, /ResetButton\("Restart heating", @Reset\(\$t\)\)/);
  const inversion = { ...event, check: { ...event.check, direction: "increase" } };
  assert.match(prepareExperiment(assembled.program, parser, library, inversion).failure, /observed 4 s to 2 s/);

  const late = assembleSceneDraft(source.replace("4 - 2*$input", "4 + 8*$input"), library, event, copy);
  assert.ok(late.program, late.failure);
  assert.match(prepareExperiment(late.program, parser, library, event).failure, /event must appear/);
});

test("the step format displays the intermediate data of a sequence transformation", () => {
  const frame = (title, first, second) => ({
    title, detail: title, rows: [first, second].map((row) => row.map((value) => ({ value }))),
  });
  const first = frame("Input", ["A", "A", "A", "B", "B"], []);
  const final = frame("Encoded", [], ["A×3", "B×2"]);
  const scene = { title: "Compression", caption: "Follow each run.", model: { kind: "sequence", lanes: ["Input", "Output"], frames: [first, final] } };
  const source = () => `root = StepDraft(${JSON.stringify({ title: "Encode runs", topic: "technology", scene })})`;
  const assembled = assembleStepDraft(source(), library, "sequence", "One token can represent a run.");
  assert.ok(assembled.program, assembled.failure);
  const parsed = prepareExperiment(assembled.program, parser, library, { interaction: "sequence", check: null });
  assert.ok(parsed.rendered, parsed.failure);
  scene.model.frames[1].rows[0] = [{ value: "A", muted: true }];
  assert.ok(assembleStepDraft(source(), library, "sequence", "Excluded data stays visible.").program);
  assert.match(assembleStepDraft(source(), library, "motion", "Answer.").failure, /planned motion/);
  scene.model.frames[1] = { ...first, title: "Different description" };
  assert.match(assembleStepDraft(source(), library, "sequence", "Answer.").failure, /sequence itself must change/);
});

test("the motion format tracks the same bodies and their orientation across poses", () => {
  const frame = (title, x, heading) => ({ title, detail: title, poses: [{ x: 50, y: 29 }, { x, y: 29, heading }] });
  const scene = {
    title: "Two bodies", caption: "Watch the same side of the smaller body.",
    model: {
      kind: "motion",
      actors: [{ label: "Center", kind: "body", color: "blue" }, { label: "Orbiting", kind: "body", color: "orange" }],
      frames: [frame("Left", 20, 0), frame("Right", 80, 180)],
    },
  };
  const source = () => `root = StepDraft(${JSON.stringify({ title: "Rotation and orbit", topic: "physics", scene })})`;
  const assembled = assembleStepDraft(source(), library, "motion", "Follow the orientation while moving through the frames.");
  assert.ok(assembled.program, assembled.failure);
  const prepared = prepareExperiment(assembled.program, parser, library, { interaction: "motion", check: null });
  assert.ok(prepared.rendered, prepared.failure);
  scene.model.frames[1].poses.pop();
  assert.match(assembleStepDraft(source(), library, "motion", "Answer.").failure, /one pose per actor/);
});

test("excluding candidates changes a sequence even when the original values stay visible", () => {
  const rows = (muted, highlight = false) => [[{ value: "1", muted }, { value: "3", highlight }]];
  const draft = {
    title: "Candidates", topic: "technology",
    scene: { title: "Elimination", caption: "Crossed-out values are no longer candidates.",
      model: { kind: "sequence", lanes: ["Values"], frames: [
        { title: "Before", detail: "Both values are candidates.", rows: rows(false) },
        { title: "After", detail: "Only the larger value remains.", rows: rows(true) },
      ] } },
  };
  const source = () => `root = StepDraft(${JSON.stringify(draft)})`;
  assert.ok(assembleStepDraft(source(), library, "sequence", "One candidate remains.").program);
  draft.scene.model.frames[1].rows = rows(false, true);
  assert.match(assembleStepDraft(source(), library, "sequence", "Only a highlight changes.").failure, /sequence itself must change/);
});

test("a facing body derives its heading from its target at every frame", () => {
  const actor = (label, color, faces) => ({ label, kind: "body", color, faces });
  const model = {
    kind: "motion",
    actors: [actor("Center", "blue"), actor("Orbiter", "orange", 0)],
    frames: [[82, 29], [50, 12], [18, 29], [50, 46], [82, 29]].map(([x, y], i) => ({
      title: `Frame ${i + 1}`, detail: "Compare the axis.", poses: [{ x: 50, y: 29 }, { x, y }],
    })),
  };
  const draft = { title: "Rotation", topic: "physics", scene: { title: "Facing", caption: "Follow the marker.", model } };
  const source = () => `root = StepDraft(${JSON.stringify(draft)})`;
  const assembled = assembleStepDraft(source(), library, "motion", "The mark faces the center.");
  assert.ok(assembled.program, assembled.failure);
  assert.deepEqual(model.frames.map((_, index) => stepHeading(model, index, 1)), [180, 90, 0, -90, -180]);
  model.frames[1].poses[1].heading = 270;
  assert.match(assembleStepDraft(source(), library, "motion", "The mark faces the center.").failure, /omit its heading/);
});

test("a scene cannot hide an unchecked or out-of-range temperature behind a valid graphical change", () => {
  const drag = { interaction: "slider", check: {
    state: "$input", from: 0, to: 10, property: "height", direction: "decrease",
    measurement: { label: "Surface temperature", unit: "°C", min: 15, max: 35 },
  } };
  const draft = (reading, objects = "[]") => `root = SceneDraft({title:"Cool a wet surface",topic:"physics",sceneTitle:"Cooling",controlLabel:"Airflow",resetLabel:"Reset",objects:${objects},effect:{kind:"rect",x:100,y:100,w:10,h:90-$input*8},handle:"none",duration:2,unit:"s",speed:1,caption:"Compare the readings.",reading:${reading}})`;
  const bad = assembleSceneDraft(draft("30-$input*8"), library, drag, copy);
  assert.ok(bad.program, bad.failure);
  assert.match(prepareExperiment(bad.program, parser, library, drag).failure, /between 15 and 35 °C/);

  const good = assembleSceneDraft(draft("30-$input"), library, drag, copy);
  assert.ok(good.program, good.failure);
  assert.ok(prepareExperiment(good.program, parser, library, drag).rendered);

  const unverified = { ...drag, check: { ...drag.check, measurement: undefined } };
  const loose = assembleSceneDraft(draft("30-$input", '[{kind:"text",x:20,y:60,text:"T=" + (30-$input*8) + "°"}]'), library, unverified, copy);
  assert.ok(loose.program, loose.failure);
  assert.match(prepareExperiment(loose.program, parser, library, unverified).failure, /numerical temperatures/);
});
