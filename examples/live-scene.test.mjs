import assert from "node:assert/strict";
import { test } from "node:test";
import { createLibrary, createParser, defineComponent, evaluateRoot } from "@openuidev/lang-core";
import { z } from "zod";
import spec from "../src/generated/spec.json" with { type: "json" };
import { liveObjects, liveTiming, wavePoints } from "../src/lib/live-scene.ts";
import { mathFunctions } from "../src/lib/model-functions.ts";

// Tests run in Node without JSX support. Parsing uses the real generated spec;
// evaluation uses replica components (permissive props) plus the real functions.
const replica = (name) => defineComponent({ name, props: z.looseObject({}), component: () => null });
const library = createLibrary({
  components: ["Experiment", "Note", "Slider", "Choice", "LiveScene", "ResetButton"].map(replica),
  functions: mathFunctions,
  root: "Experiment",
});
const orderedReplica = (name, shape) => defineComponent({ name, props: z.looseObject(shape), component: () => null });
const serializingLibrary = createLibrary({
  components: [
    orderedReplica("Experiment", { title: z.string(), topic: z.string(), blocks: z.array(z.any()) }),
    orderedReplica("Note", { text: z.string() }),
    orderedReplica("LiveScene", { title: z.string(), objects: z.array(z.any()), time: z.number(), duration: z.number(), unit: z.string(), speed: z.number(), caption: z.string() }),
    orderedReplica("Choice", { label: z.string(), options: z.array(z.string()), selected: z.number() }),
    orderedReplica("ResetButton", { label: z.string(), action: z.any() }),
  ],
  functions: mathFunctions,
  root: "Experiment",
});
import { checkExperiment, hasConnectedSliders, hasValidInitialModels, withoutDeadControls } from "../src/lib/program-validation.ts";
import { coolingExample, projectileExample, samples, sortingExample, spreadExample, springExample, waterCycleExample, waveExample } from "../src/lib/samples.ts";

test("a drag must produce the planned visible effect and keep the scene valid through its range", () => {
  const parse = createParser(spec.schema, spec.root).parse;
  const program = `root = Experiment("Experiment", "physics", [scene])
$t = 0
$x = 50
scene = LiveScene("Test", [{kind: "circle", x: $x, y: 120, r: 5, dragX: "$x", dragXMin: 30, dragXMax: 100}, {kind: "line", x1: 20, y1: 60, x2: 20 + $x, y2: 60, observe: true}], $t, 2, "s", 1, "The line grows.")`;
  const contract = { interaction: "dragX", check: { state: "$x", from: 50, to: 80, property: "length", direction: "increase" } };
  assert.equal(checkExperiment(parse(program), library, contract), null);
  assert.match(checkExperiment(parse(program), library, { ...contract, check: { ...contract.check, to: 150 } }), /unreachable/);
  assert.match(checkExperiment(parse(program.replace("20 + $x", "80")), library, contract), /change is missing/);
  assert.match(checkExperiment(parse(program.replace("20 + $x", "200 - $x")), library, contract), /change is missing/);
  assert.match(checkExperiment(parse(program.replace("20 + $x", "20 + $x * 4")), library, contract), /out of view/);
  assert.match(checkExperiment(parse(program.replace("20 + $x", "$x > 90 ? 9000 : 20 + $x")), library, contract), /invalid scene/);
});

test("a click must be reachable from the starting scene and can reveal an object", () => {
  const parse = createParser(spec.schema, spec.root).parse;
  const program = `root = Experiment("Experiment", "technology", [scene])
$t = 0
$on = 0
scene = LiveScene("Test", [{kind: "rect", x: 30, y: 20, w: 40, h: 20, fill: true, click: "$on", clickValue: 1}, {kind: "circle", x: 100, y: 55, r: 10, fill: true, opacity: $on, observe: true}], $t, 2, "s", 1, "The circle becomes visible.")`;
  const contract = { interaction: "click", check: { state: "$on", from: 0, to: 1, property: "opacity", direction: "increase" } };
  assert.equal(checkExperiment(parse(program), library, contract), null);
  assert.match(checkExperiment(parse(program.replace("x: 30", "x: 500")), library, contract), /unreachable/);
});

test("wave helper produces a bounded sine path and rejects degenerate input", () => {
  const points = wavePoints({ x0: 0, y0: 120, length: 400, amplitude: 30, wavelength: 160, phase: 0 });
  assert.equal(points[0].y, 120);
  assert.ok(points.length > 100);
  assert.ok(points.every(({ x, y }) => x >= 0 && x <= 400 && y >= 90 && y <= 150));
  assert.throws(() => mathFunctions.find((f) => f.name === "Wave").fn({ x0: 0, y0: 0, length: 0, amplitude: 1, wavelength: 10, phase: 0 }));
});

test("offline samples parse, validate and wire every control to the animation", () => {
  const parse = createParser(spec.schema, spec.root).parse;
  for (const example of [projectileExample, waveExample, coolingExample, sortingExample, waterCycleExample, spreadExample, springExample]) {
    const parsed = parse(example);
    assert.deepEqual(parsed.meta.errors, []);
    assert.equal(hasConnectedSliders(parsed), true);
    assert.equal(hasValidInitialModels(parsed, library), true);
    assert.ok(parsed.root.props.blocks.some((b) => b.typeName === "LiveScene"), "sample has a LiveScene");
  }
  assert.equal(samples.length >= 2, true);
});

test("unitless sliders and math topics stay within the generated contract", () => {
  assert.equal(spec.schema.$defs.Slider.properties.unit.minLength, undefined);
  assert.ok(spec.schema.$defs.Experiment.properties.topic.enum.includes("math"));
});

test("changing the room keeps the cooling experiment's initial drink temperature fixed", () => {
  const parsed = createParser(spec.schema, spec.root).parse(coolingExample);
  const functions = Object.fromEntries(Object.entries(library.toJSONSchema().functions ?? {}).map(([name, definition]) =>
    [name, { ...definition, fn: library.functions[name].fn }]));
  for (const room of [0, 22, 35]) {
    const root = evaluateRoot(parsed, {
      library, store: null, errors: [],
      ctx: { getState: (name) => name === "$room" ? room : parsed.stateDeclarations[name], resolveRef: () => undefined, functions },
    });
    const scene = root.props.blocks.find((block) => block.typeName === "LiveScene");
    const drink = scene.props.objects.find((object) => object.kind === "circle");
    assert.equal((200 - drink.y) / 1.7, 90);
  }
});

test("a parameter comparison also rejects calculations that break during playback", () => {
  const program = `root = Experiment("Playback", "physics", [scene, input])
$t = 0
$input = 0
scene = LiveScene("Test", [{kind: "circle", x: 60, y: 60, r: 10 - 20 * $t}, {kind: "line", x1: 20, y1: 100, x2: 40 + 20 * $input, y2: 100, observe: true}], $t, 2, "s", 1, "Watch the scene.")
input = Slider("Input", "", 0, 1, 1, $input)`;
  const contract = { interaction: "slider", check: { state: "$input", from: 0, to: 1, property: "length", direction: "increase" } };
  assert.match(checkExperiment(createParser(spec.schema, spec.root).parse(program), library, contract), /during playback/);
});

test("gas molecules stay inside the box, move with speed and are deterministic", () => {
  const gas = mathFunctions.find((f) => f.name === "GasMolecules");
  const at = (speed, time) => gas.fn({ x0: 20, y0: 20, width: 200, height: 100, count: 40, speed, time, seed: 7 });
  const still = at(0, 5);
  const moved = at(60, 5);
  assert.deepEqual(at(60, 5), moved, "same inputs, same positions");
  assert.notDeepEqual(still, moved, "speed moves particles");
  assert.deepEqual(at(60, 0), at(0, 99), "time zero matches rest positions");
  for (const { x, y } of moved) {
    assert.ok(x >= 20 && x <= 220 && y >= 20 && y <= 120);
  }
  assert.throws(() => gas.fn({ x0: 0, y0: 0, width: 200, height: 100, count: 121, speed: 1, time: 0, seed: 1 }));
  const range = mathFunctions.find((f) => f.name === "Range");
  assert.deepEqual(range.fn({ start: 0, end: 4, count: 3 }), [0, 2, 4]);
});

test("a map program with reactive markers parses and validates", () => {
  const program = `root = Experiment("Why is Singapore a giant port?", "neutral", [intro, map, mode, reset])
intro = Note("Singapore sits on the strait connecting the Indian Ocean and the Pacific, so most Asia-Europe shipping passes within a few kilometers of it.")
$t = 0
$mode = 0
map = MapView("The Malacca strait chokepoint", 1.29, 103.85, 7, [{lat: 1.29, lon: 103.85, label: "Singapore", color: "orange"}, {lat: $mode == 0 ? 5.4 : 22.3, lon: $mode == 0 ? 100.2 : 114.1, label: $mode == 0 ? "Indian Ocean side" : "Pacific side", color: "blue"}])
mode = Choice("Sea side", ["Indian Ocean", "Pacific"], $mode)
reset = ResetButton("Reset", @Reset($t, $mode))`;
  const parsed = createParser(spec.schema, spec.root).parse(program);
  assert.deepEqual(parsed.meta.errors, []);
  assert.equal(hasConnectedSliders(parsed), true);
});

test("a still diagram without time in its objects passes validation", () => {
  const parsed = createParser(spec.schema, spec.root).parse(waterCycleExample);
  assert.ok(hasConnectedSliders(parsed), "choice-driven diagram is valid although time is unused");
});

test("scene timing expressions count as slider connections", () => {
  const program = `root = Experiment("t", "neutral", [scene, speed, reset])
$t = 0
$rate = 1
scene = LiveScene("s", [{kind: "circle", x: 40 + 10 * $t, y: 40, r: 5}], $t, 4, "s", $rate, "d")
speed = Slider("Playback speed", "x", 0.5, 2, 0.5, $rate)
reset = ResetButton("r", @Reset($t, $rate))`;
  const parsed = createParser(spec.schema, spec.root).parse(program);
  assert.equal(hasConnectedSliders(parsed), true);
});

test("validation rejects drag targets that are not declared numeric state", () => {
  const program = `root = Experiment("t", "neutral", [scene, reset])
$t = 0
scene = LiveScene("s", [{kind: "circle", x: 40, y: 40, r: 10, dragX: "$missing"}], $t, 1, "s", 1, "d")
reset = ResetButton("r", @Reset($t))`;
  const parsed = createParser(spec.schema, spec.root).parse(program);
  assert.equal(hasValidInitialModels(parsed, library), false, "undeclared drag target rejected");
});

test("a dead choice can be removed while keeping the working explanation", () => {
  const program = `root = Experiment("Почему лёд объемнее воды?", "physics", [intro, scene, mode, reset])
intro = Note("При замерзании молекулы воды образуют решетку с пустотами, поэтому лёд занимает больше объёма.")
$t = 0
$mode = 0
scene = LiveScene("Молекулы", [{kind: "circle", x: 40 + 10 * $t, y: 40, r: 5, color: "blue"}, {kind: "circle", x: 100, y: 40, r: 5, color: "teal"}], $t, 2, "s", 1, "Слева жидкость, справа кристалл.")
mode = Choice("Состояние воды", ["Жидкая вода", "Лёд"], $mode)
reset = ResetButton("Сброс", @Reset($t, $mode))`;
  const parse = createParser(spec.schema, spec.root).parse;
  const parsed = parse(program);
  assert.equal(hasConnectedSliders(parsed), false, "the original choice is dead");
  const stripped = withoutDeadControls(parsed, serializingLibrary);
  assert.ok(stripped, "dead control is stripped");
  const reparsed = parse(stripped);
  assert.deepEqual(reparsed.meta.errors, []);
  assert.equal(hasConnectedSliders(reparsed), true);
  assert.equal(hasValidInitialModels(reparsed, library), true);
  assert.equal(reparsed.root.props.blocks.some((block) => block.typeName === "Choice"), false);
});

test("validation rejects dead sliders, undeclared time and out-of-range objects", () => {
  const parse = createParser(spec.schema, spec.root).parse;
  const dead = projectileExample.replaceAll("$speed", "20");
  assert.equal(hasConnectedSliders(parse(dead)), false);
  const noTime = projectileExample.replace("$t, 4.5", "$missing, 4.5");
  assert.equal(hasConnectedSliders(parse(noTime)), false);
  const badObject = projectileExample.replace('r: 7, color: "blue"', 'r: -3, color: "blue"');
  assert.equal(hasValidInitialModels(parse(badObject), library), false);
  assert.equal(liveObjects.safeParse([{ kind: "circle", x: 0, y: 0, r: 1 }]).success, true);
  assert.equal(liveTiming.safeParse({ duration: 8, speed: 1 }).success, true);
  assert.equal(liveTiming.safeParse({ duration: 8, speed: 100 }).success, false);
});
