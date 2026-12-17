import { evaluateRoot, isElementNode, jsonToOpenUI, parseMessage, walkAST, type ASTNode, type ElementNode, type Library, type OpenUIError, type ParseResult, type Parser } from "@openuidev/lang-core";
import { z } from "zod";
import { experimentCheck, isStepMode, sceneMeasurement, type ExperimentCheck } from "./experiment-check.ts";
import { stepSceneProps } from "./step-scene.ts";
import { liveHeight, liveObjects, liveTiming, liveWidth, objectPoints, type LiveObject } from "./live-scene.ts";

export const localResetPlan = z.object({
  steps: z.array(z.object({
    type: z.literal("reset"),
    targets: z.array(z.string().regex(/^\$[a-z][a-z0-9_]{0,63}$/i)).min(1).max(8),
  })).min(1).max(8),
});

function collectDependencies(output: unknown, dependencies: Set<string>) {
  if (Array.isArray(output)) {
    for (const item of output) collectDependencies(item, dependencies);
    return;
  }
  if (typeof output !== "object" || output === null) return;
  if (!("k" in output)) {
    for (const value of Object.values(output)) collectDependencies(value, dependencies);
    return;
  }
  walkAST(output as ASTNode, (node) => {
    if (node.k === "StateRef") dependencies.add(node.n);
  });
}

function visualDependencies(blocks: unknown[]) {
  const dependencies = new Set<string>();
  for (const block of blocks.filter(isElementNode)) {
    if (block.typeName === "LiveScene") collectDependencies([block.props.objects, block.props.duration, block.props.speed], dependencies);
    if (block.typeName === "MapView") collectDependencies([block.props.markers, block.props.centerLat, block.props.centerLon, block.props.zoom], dependencies);
  }
  return dependencies;
}

function controlStateName(block: ElementNode) {
  if (!["Slider", "Choice"].includes(block.typeName)) return undefined;
  return stateName(block.typeName === "Choice" ? block.props.selected : block.props.value);
}

function stateName(binding: unknown) {
  return typeof binding === "object" && binding !== null
    && "k" in binding && binding.k === "StateRef"
    && "n" in binding && typeof binding.n === "string" ? binding.n : undefined;
}

function deadControlIds(result: ParseResult) {
  const blocks = result.root?.props.blocks;
  if (!Array.isArray(blocks)) return new Set<string>();
  const dependencies = visualDependencies(blocks);
  const dead = new Set<string>();
  for (const block of blocks.filter(isElementNode)) {
    const state = controlStateName(block);
    if (state && !dependencies.has(state) && block.statementId) dead.add(block.statementId);
  }
  return dead;
}

export function withoutDeadControls(result: ParseResult, library: Library) {
  const root = result.root;
  const blocks = root?.props.blocks;
  if (!root || !Array.isArray(blocks)) return null;
  const dead = deadControlIds(result);
  if (!dead.size) return null;
  const remaining = blocks.filter((block) => !isElementNode(block) || !block.statementId || !dead.has(block.statementId));
  if (remaining.length === blocks.length) return null;
  return jsonToOpenUI({ ...root, props: { ...root.props, blocks: remaining } }, library,
    { stateDeclarations: result.stateDeclarations });
}

export function hasConnectedSliders(result: ParseResult): boolean {
  const blocks = result.root?.props.blocks;
  if (!Array.isArray(blocks)) return false;
  const elements = blocks.filter(isElementNode);
  const dependencies = visualDependencies(blocks);
  const selectorCounts = new Map<string, number>();
  const numericBindings = new Set<string>();
  return elements.every((block) => {
    const chooser = block.typeName === "Choice";
    if (!chooser && !["Slider", "LiveScene"].includes(block.typeName)) return true;
    const binding = chooser ? block.props.selected : block.typeName === "LiveScene" ? block.props.time : block.props.value;
    if (!(typeof binding === "object" && binding !== null
      && "k" in binding && binding.k === "StateRef"
      && "n" in binding && typeof binding.n === "string"
      && Number.isFinite(result.stateDeclarations[binding.n]))) return false;
    if (chooser) {
      const items = block.props.options;
      const initial = result.stateDeclarations[binding.n];
      if (typeof initial !== "number" || !Number.isInteger(initial) || initial < 0
        || !Array.isArray(items) || initial >= items.length) return false;
      const previous = selectorCounts.get(binding.n);
      if (numericBindings.has(binding.n) || previous !== undefined) return false;
      selectorCounts.set(binding.n, items.length);
      return dependencies.has(binding.n);
    }
    if (selectorCounts.has(binding.n)) return false;
    numericBindings.add(binding.n);
    if (block.typeName === "Slider") {
      const { min, max, step } = block.props;
      const initial = result.stateDeclarations[binding.n];
      if (typeof min !== "number" || typeof max !== "number" || typeof step !== "number"
        || typeof initial !== "number" || initial < min || initial > max
        || min >= max || step <= 0 || step > max - min) return false;
    }
    if (block.typeName === "LiveScene") return true;
    return dependencies.has(binding.n);
  });
}

function modelEvaluator(result: ParseResult, library: Library, diagnostics?: string[]) {
  const schema = library.toJSONSchema();
  const functions = Object.fromEntries(Object.entries(schema.functions ?? {}).flatMap(([name, def]) => {
    const model = library.functions?.[name];
    return model ? [[name, { ...def, fn: model.fn }]] : [];
  }));
  return (state?: Record<string, number>) => {
    const errors: OpenUIError[] = [];
    try {
      const root = evaluateRoot(result, {
        library, store: null, errors,
        ctx: { getState: (name) => state?.[name] ?? result.stateDeclarations[name], resolveRef: () => undefined, functions },
      });
      const blocks = root?.props.blocks;
      const valid = root && errors.length === 0 && (!Array.isArray(blocks) || blocks.every((block) => {
        if (!isElementNode(block)) return false;
        if (block.typeName === "StepScene") {
          const parsed = stepSceneProps.safeParse(block.props);
          if (!parsed.success) diagnostics?.push(...parsed.error.issues.slice(0, 10).map((issue) => `StepScene.${issue.path.join(".")}: ${issue.message}`));
          return parsed.success;
        }
        if (block.typeName !== "LiveScene") return true;
        const parsedObjects = liveObjects.safeParse(block.props.objects);
        const timing = liveTiming.safeParse(block.props);
        if (!parsedObjects.success || !timing.success) {
          if (!parsedObjects.success) diagnostics?.push(...parsedObjects.error.issues.slice(0, 10).map((issue) => `LiveScene.objects.${issue.path.join(".")}: ${issue.message}`));
          if (!timing.success) diagnostics?.push(...timing.error.issues.slice(0, 10).map((issue) => `LiveScene.${issue.path.join(".")}: ${issue.message}`));
          return false;
        }
        const numeric = { ...result.stateDeclarations, ...state };
        return parsedObjects.data.every((object) => {
          const targets = ["dragX", "dragY", "click"]
            .map((key) => (key in object ? (object as Record<string, unknown>)[key] : undefined))
            .filter((target): target is string => typeof target === "string");
          return targets.every((target) => {
            const valid = Number.isFinite(numeric[target]);
            if (!valid) diagnostics?.push(`LiveScene action references undeclared or non-numeric state ${target}`);
            return valid;
          });
        });
      }));
      diagnostics?.push(...errors.slice(0, 10).map((error) => `${error.code}: ${error.message}`));
      return valid ? root : null;
    } catch (error) {
      diagnostics?.push(error instanceof Error ? error.message : "Model evaluation failed");
      return null;
    }
  };
}

export function hasValidInitialModels(result: ParseResult, library: Library, state?: Record<string, number>): boolean {
  return !!modelEvaluator(result, library)(state);
}

type Check = NonNullable<ExperimentCheck["check"]>;
const temperatureLabel = /(?:\d+(?:[.,]\d+)?\s*°\s*[CСF](?![\p{L}])|(?:^|\s)[TТ]\s*=\s*[+−-]?\d+(?:[.,]\d+)?\s*°)/iu;

function measurementFailure(scene: ElementNode | undefined, objects: LiveObject[], check: Check) {
  if (objects.some((object) => object.kind === "text" && temperatureLabel.test(object.text)))
    return "put numerical temperatures in the checked reading, or use a qualitative label";
  if (!check.measurement) return null;
  const measured = sceneMeasurement.safeParse(scene?.props.measurement);
  const { label, unit, min, max } = check.measurement;
  if (!measured.success || measured.data.min !== min || measured.data.max !== max)
    return `the ${label} reading must stay between ${min} and ${max} ${unit}`;
  return null;
}

function inside(x: number, y: number) {
  return x >= 0 && x <= liveWidth && y >= 0 && y <= liveHeight;
}

function inScene(object: LiveObject) {
  switch (object.kind) {
    case "circle": return inside(object.x - object.r, object.y - object.r) && inside(object.x + object.r, object.y + object.r);
    case "rect": return inside(object.x, object.y) && inside(object.x + object.w, object.y + object.h);
    case "line": return inside(object.x1, object.y1) && inside(object.x2, object.y2);
    case "path":
    case "dots": return object.points.every(({ x, y }) => inside(x, y));
    case "text": return inside(object.x, object.y);
  }
}

function nonemptyGeometry(object: LiveObject) {
  switch (object.kind) {
    case "circle": return object.r > 0;
    case "rect": return object.w > 0 && object.h > 0;
    case "line": return object.x1 !== object.x2 || object.y1 !== object.y2;
    case "dots": return object.points.length > 0;
    case "path": return object.points.some(({ x, y }) => x !== object.points[0]?.x || y !== object.points[0]?.y);
    case "text": return false;
  }
}

function measure(objects: LiveObject[], { property, state, effect }: Check & { effect?: string }) {
  const observed = objects.filter((object) => effect ? object.id === effect : "observe" in object && object.observe);
  const object = observed[0];
  if (observed.length !== 1 || !inScene(object)) return undefined;
  // Measure the consequence of the action separately from its control.
  if (("dragX" in object && object.dragX === state) || ("dragY" in object && object.dragY === state)
    || ("click" in object && object.click === state)) return undefined;
  if (property === "opacity") return object.opacity ?? 1;
  if (property === "onsetTime") return (object.opacity ?? 1) >= 0.5 && nonemptyGeometry(object) ? 1 : 0;
  if (object.opacity === 0) return undefined;
  switch (property) {
    case "x":
    case "y": return object.kind === "circle" || object.kind === "rect" ? object[property] : undefined;
    case "length": return object.kind === "line" ? Math.hypot(object.x2 - object.x1, object.y2 - object.y1) : undefined;
    case "width": return object.kind === "rect" ? object.w : undefined;
    case "height": return object.kind === "rect" ? object.h : undefined;
    case "radius": return object.kind === "circle" || object.kind === "dots" ? object.r : undefined;
    case "count": return object.kind === "dots" ? object.points.length : undefined;
    case "color": return object.color ?? "ink";
  }
}

function actionStates(
  interaction: ExperimentCheck["interaction"], { state, to }: Check,
  scene: ElementNode, initialScene: ElementNode, blocks: ElementNode[], objects: LiveObject[],
) {
  const within = (value: number, min: number, max: number) => value >= min && value <= max;
  const sample = (min: number, max: number) => within(to, min, max)
    ? [min, min + (max - min) / 4, (min + max) / 2, max - (max - min) / 4, max] : null;

  if (interaction === "timeline") {
    const duration = initialScene.props.duration;
    return stateName(scene.props.time) === state && typeof duration === "number" ? sample(0, duration) : null;
  }
  if (interaction === "click") {
    return objects.some((object) => "click" in object && object.click === state && object.clickValue === to
      && inScene(object) && object.opacity !== 0) ? [to] : null;
  }
  if (interaction === "dragX" || interaction === "dragY") {
    const handle = objects.find((object) => interaction in object
      && object[interaction as keyof typeof object] === state && inScene(object) && object.opacity !== 0);
    if (!handle || handle.kind === "dots") return null;
    const width = interaction === "dragX" ? liveWidth : liveHeight;
    const min = handle[interaction === "dragX" ? "dragXMin" : "dragYMin"] ?? 0;
    const max = handle[interaction === "dragX" ? "dragXMax" : "dragYMax"] ?? width;
    const clamp = (value: number) => Math.round(Math.min(max, Math.max(min, value)) * 100) / 100;
    return clamp(to) === to ? sample(clamp(0), clamp(width))?.map(clamp) ?? null : null;
  }

  const control = blocks.find((block) => block.typeName === (interaction === "choice" ? "Choice" : "Slider")
    && controlStateName(block) === state);
  if (!control) return null;
  if (interaction === "choice") {
    const options = control.props.options;
    return Array.isArray(options) && Number.isInteger(to) && within(to, 0, options.length - 1)
      ? options.map((_, index) => index) : null;
  }
  const { min, max, step } = control.props;
  if (typeof min !== "number" || typeof max !== "number" || typeof step !== "number" || step <= 0) return null;
  const index = (to - min) / step;
  if (Math.abs(index - Math.round(index)) > 1e-6) return null;
  const last = Math.floor((max - min) / step + 1e-8);
  return sample(min, min + last * step)
    ?.map((value) => min + Math.round((value - min) / step) * step) ?? null;
}

function checkExploration(result: ParseResult, library: Library, contract: ExperimentCheck): string | null {
  const { actions, checks } = contract;
  if (!actions || !checks) return "missing exploration actions or checks";
  const blocks = result.root?.props.blocks;
  if (!Array.isArray(blocks)) return "invalid blocks";
  const elements = blocks.filter(isElementNode);
  const scenes = elements.filter((b) => b.typeName === "LiveScene");
  if (scenes.length !== 1 || elements.some((b) => ["Slider", "Choice", "StepScene"].includes(b.typeName)))
    return "an exploration requires one LiveScene with direct actions";
  const scene = scenes[0];
  if (stateName(scene.props.time) !== "$t" || result.stateDeclarations.$t !== 0)
    return "declare the exploration clock $t = 0";
  if (Object.keys(result.stateDeclarations).some((state) => state !== "$t" && !actions.some((a) => a.state === state)))
    return "unplanned exploration state";
  const raw = scene.props.objects;
  if (!Array.isArray(raw)) return "expected a literal objects array";
  for (const a of actions) {
    if (result.stateDeclarations[a.state] !== a.from) return `invalid default for ${a.state}`;
    const target = raw.find((o) => o?.id === a.target);
    if (!target || target[a.interaction] !== a.state) return `missing action on ${a.target}`;
    if (a.interaction !== "click") {
      if (target[`${a.interaction}Min`] !== Math.min(a.from, a.to)
        || target[`${a.interaction}Max`] !== Math.max(a.from, a.to)) return `invalid drag binding or bounds on ${a.target}`;
    }
  }
  const evaluate = modelEvaluator(result, library);
  const combinations: Record<string, number>[] = [{}];
  for (const a of actions) {
    const current = combinations.splice(0);
    for (const state of current) for (const value of [a.from, a.to]) combinations.push({ ...state, [a.state]: value });
  }
  combinations.push(Object.fromEntries(actions.map((a) => [a.state, a.interaction === "click" ? a.from : (a.from + a.to) / 2])));
  for (const state of combinations) {
    const initial = evaluate(state)?.props.blocks;
    const initialScene = Array.isArray(initial) && initial.filter(isElementNode).find((b) => b.typeName === "LiveScene");
    if (!initialScene) return "invalid scene at combined input settings";
    const duration = initialScene.props.duration;
    if (typeof duration !== "number") return "invalid scene duration";
    for (const fraction of scene.props.playback === false ? [0] : [0, 0.25, 0.5, 0.75, 1]) {
      const rendered = evaluate({ ...state, $t: duration * fraction })?.props.blocks;
      const current = Array.isArray(rendered) && rendered.filter(isElementNode).find((b) => b.typeName === "LiveScene");
      const parsed = liveObjects.safeParse(current && current.props.objects);
      if (!parsed.success) return `invalid scene at combined settings ${JSON.stringify(state)}`;
      const objects = parsed.data;
      const ids = objects.map((o) => o.id).filter(Boolean);
      if (ids.length !== new Set(ids).size) return "scene object ids must be unique";
      for (const o of objects) for (const kind of ["dragX", "dragY", "click"] as const) {
        if (kind in o && o[kind as keyof typeof o] && !actions.some((a) => a.target === o.id && a.interaction === kind && a.state === o[kind as keyof typeof o]))
          return "unplanned scene interaction";
      }
      for (const a of actions) {
        const target = objects.find((o) => o.id === a.target);
        if (!target || !inScene(target) || !nonemptyGeometry(target) || target.opacity === 0)
          return `action target ${a.target} is hidden or out of view at combined settings`;
        if (a.interaction === "click" && (!("clickValue" in target) || target.clickValue !== (state[a.state] === a.from ? a.to : a.from)))
          return `click on ${a.target} must work in both directions`;
        if (a.interaction !== "click") {
          const referenceBlocks = evaluate({ ...state, [a.state]: a.from, $t: duration * fraction })?.props.blocks;
          const referenceScene = Array.isArray(referenceBlocks) && referenceBlocks.filter(isElementNode).find((b) => b.typeName === "LiveScene");
          const referenceObjects = liveObjects.safeParse(referenceScene && referenceScene.props.objects);
          const reference = referenceObjects.success && referenceObjects.data.find((o) => o.id === a.target);
          if (!reference) return `missing drag target ${a.target}`;
          const points = objectPoints(target), previous = objectPoints(reference);
          const axis = a.interaction === "dragX" ? "x" : "y";
          const other = axis === "x" ? "y" : "x";
          if (points.length !== previous.length || points.some((p, i) =>
            Math.abs(p[axis] - previous[i][axis] - (state[a.state] - a.from)) > 1e-5
            || Math.abs(p[other] - previous[i][other]) > 1e-5)) return `drag target ${a.target} must follow ${a.state} without distortion`;
        }
      }
      for (const c of checks) {
        const badReading = measurementFailure(current || undefined, objects, c);
        if (badReading) return badReading;
        if (measure(objects, c) === undefined) return `effect ${c.effect} is missing or out of view at combined settings`;
      }
    }
  }
  // Compare each cause independently, with the other inputs held at its declared context.
  for (const c of checks) {
    const action = actions.find((a) => a.state === c.state)!;
    const context = { ...result.stateDeclarations, ...c.given, [c.state]: c.from };
    const failure = checkSingleExperiment({ ...result, stateDeclarations: context }, library, { interaction: action.interaction, check: c });
    if (failure) return `${c.state} → ${c.effect}: ${failure}`;
  }
  return null;
}

export function checkExperiment(result: ParseResult, library: Library, contract: ExperimentCheck): string | null {
  if (!experimentCheck.safeParse(contract).success) return "invalid experiment contract";
  // Direct generation has no model-authored experiment contract. Parsing, bindings and
  // registered model schemas are still checked by prepareExperiment before this point.
  if (contract.interaction === "direct") {
    const blocks = modelEvaluator(result, library)()?.props.blocks;
    if (!Array.isArray(blocks)) return "invalid direct response";
    return blocks.filter(isElementNode).some((b) => b.typeName === "LiveScene" && b.props.measurement != null
      && !sceneMeasurement.safeParse(b.props.measurement).success) ? "invalid scene reading" : null;
  }
  if (contract.interaction === "explore") return checkExploration(result, library, contract);
  return checkSingleExperiment(result, library, contract);
}

function checkSingleExperiment(result: ParseResult, library: Library, contract: ExperimentCheck): string | null {
  const blocks = result.root?.props.blocks;
  if (!Array.isArray(blocks)) return "invalid blocks";
  const elements = blocks.filter(isElementNode);
  const scenes = elements.filter((block) => block.typeName === "LiveScene");
  const stepScenes = elements.filter((block) => block.typeName === "StepScene");
  const { interaction, check } = contract;
  if (isStepMode(interaction)) {
    const scene = stepSceneProps.safeParse(stepScenes[0]?.props);
    return stepScenes.length === 1 && !scenes.length && scene.success && scene.data.model.kind === interaction
      ? null : "expected one valid scene in the planned step format";
  }
  if (stepScenes.length) return "unexpected step scene";
  if (!check) return !scenes.length && (interaction === "none" || elements.some((block) => block.typeName === "MapView"))
    ? null : "unexpected scene";
  if (scenes.length !== 1) return "expected exactly one LiveScene";
  if (result.stateDeclarations[check.state] !== check.from)
    return `invalid starting state: declare ${check.state} = ${check.from}`;

  const evaluate = modelEvaluator(result, library);
  const sceneAt = (state?: Record<string, number>) => {
    const blocks = evaluate(state)?.props.blocks;
    return Array.isArray(blocks) ? blocks.filter(isElementNode).find((block) => block.typeName === "LiveScene") : undefined;
  };
  const firstScene = sceneAt();
  if (!firstScene) return "invalid starting scene";
  const firstObjects = liveObjects.safeParse(firstScene.props.objects);
  if (!firstObjects.success) return "invalid starting objects";
  const clock = stateName(scenes[0].props.time);
  const duration = firstScene.props.duration;
  if (check.atTime !== undefined && (!clock || clock === check.state || typeof duration !== "number" || check.atTime >= duration))
    return "atTime must be before the clock loops, with a clock separate from the compared input";
  const observationState = (value: number) => ({
    [check.state]: value,
    ...(clock && check.atTime !== undefined && { [clock]: check.atTime }),
  });
  const initialMeasurementFailure = measurementFailure(firstScene, firstObjects.data, check);
  if (initialMeasurementFailure) return initialMeasurementFailure;
  const states = actionStates(interaction, check, scenes[0], firstScene, elements, firstObjects.data);
  if (!states) return `unreachable action: ${interaction} must set ${check.state} to ${check.to}`;

  const observationObjects = liveObjects.safeParse(sceneAt(observationState(check.from))?.props.objects);
  if (!observationObjects.success) return "invalid scene at the planned observation time";
  let before = measure(observationObjects.data, check);
  if (before === undefined) return `observation out of view or missing at ${check.state} = ${check.from}; use one visible effect object with a measurable ${check.property}`;
  let after: ReturnType<typeof measure>;
  for (const value of new Set([check.from, check.to, ...states])) {
    const nextScene = sceneAt(observationState(value));
    const objects = liveObjects.safeParse(nextScene?.props.objects);
    if (!objects.success) return `invalid scene within the action range at ${check.state} = ${value}`;
    const sceneDuration = nextScene?.props.duration;
    if (check.atTime !== undefined && (typeof sceneDuration !== "number" || check.atTime >= sceneDuration))
      return `atTime must be before the clock loops at ${check.state} = ${value}`;
    const badReading = measurementFailure(nextScene, objects.data, check);
    if (badReading) return `${badReading} at ${check.state} = ${value}`;
    if (clock && clock !== check.state && typeof sceneDuration === "number") {
      for (const fraction of [0, 0.25, 0.5, 0.75, 1]) {
        const time = sceneDuration * fraction;
        const playingScene = sceneAt({ [check.state]: value, [clock]: time });
        const playingObjects = liveObjects.safeParse(playingScene?.props.objects);
        if (!playingObjects.success) return `invalid scene during playback at ${clock} = ${time}, ${check.state} = ${value}`;
        const reading = measurementFailure(playingScene, playingObjects.data, check);
        if (reading) return `${reading} during playback at ${clock} = ${time}`;
      }
    }
    const measured = measure(objects.data, check);
    if (measured === undefined) return `observation out of view or missing at ${check.state} = ${value}`;
    if (value === check.to) after = measured;
  }
  if (after === undefined) return "observation out of view or missing at the target state";

  let threshold = check.property === "opacity" ? 0.05 : check.property === "count" ? 1 : 2;
  let unit = "";
  if (check.property === "onsetTime") {
    const time = stateName(scenes[0].props.time);
    const { duration } = firstScene.props;
    if (!time || time === check.state || typeof duration !== "number")
      return "onsetTime requires a clock separate from the compared input";
    if (before !== 0 || after !== 0) return "the event must be hidden at the shared starting time";
    // Sample one playback cycle at both endpoints. Looking at the clock-independent initial frame
    // alone misses an event whose timing changes even though its final appearance is identical.
    const steps = 24;
    threshold = duration / steps;
    unit = ` ${firstScene.props.unit}`;
    let badReading: string | null = null;
    const onset = (value: number) => {
      let first: number | undefined;
      for (let step = 1; step < steps; step++) {
        const timeValue = step * threshold;
        const scene = sceneAt({ [check.state]: value, [time]: timeValue });
        const objects = liveObjects.safeParse(scene?.props.objects);
        if (!objects.success) return undefined;
        badReading = measurementFailure(scene, objects.data, check);
        if (badReading) return undefined;
        const visible = measure(objects.data, check);
        if (visible === undefined) return undefined;
        if (visible === 1) {
          if (!check.measurement) return timeValue;
          first ??= timeValue;
        }
      }
      return first;
    };
    before = onset(check.from);
    if (badReading) return badReading;
    after = onset(check.to);
    if (badReading) return badReading;
    if (before === undefined || after === undefined)
      return "the event must appear on screen before the clock loops in both conditions";
  }
  if (typeof before === "string" || typeof after === "string")
    return typeof before === typeof after && before !== after ? null : "expected color change is missing";

  const delta = after - before;
  const effect = check.direction === "increase" ? delta : check.direction === "decrease" ? -delta : Math.abs(delta);
  const tolerance = check.property === "onsetTime" ? threshold * 1e-8 : 0;
  return effect >= threshold - tolerance ? null
    : `expected visible change is missing: ${check.property} must ${check.direction}, observed ${before}${unit} to ${after}${unit}`;
}

export function prepareExperiment(program: string, parser: Parser, library: Library, contract?: ExperimentCheck) {
  const validStructure = (result: ParseResult) => result.root?.typeName === library.root
    && !result.meta.incomplete && !result.meta.unresolved.length && !result.meta.errors.some((error) => error.severity !== "warning")
    && !result.queryStatements.length && !result.mutationStatements.length;

  const details: string[] = [];
  const structureDetails = (result: ParseResult) => [
    ...result.meta.errors.filter((error) => error.severity !== "warning").slice(0, 10).map((error) => `${error.code}: ${error.message}`),
    ...(result.meta.unresolved.length ? [`Unresolved references: ${JSON.stringify(result.meta.unresolved).slice(0, 2000)}`] : []),
    ...(result.meta.incomplete ? ["The parser reports an incomplete program"] : []),
    ...(result.root?.typeName !== library.root ? [`Expected root ${library.root}, received ${result.root?.typeName ?? "none"}`] : []),
    ...(result.queryStatements.length || result.mutationStatements.length ? ["Queries and mutations are not permitted"] : []),
  ];
  try {
    let rendered = parser.parse(parseMessage(program).content);
    if (!validStructure(rendered)) return { failure: "invalid or incomplete OpenUI program", details: structureDetails(rendered) } as const;
    if (!hasConnectedSliders(rendered)) {
      const stripped = withoutDeadControls(rendered, library);
      if (!stripped) return { failure: "invalid control or binding", details: ["Controls must reference declared numeric state, use valid bounds, and affect the scene"] } as const;
      rendered = parser.parse(stripped);
      if (!validStructure(rendered) || !hasConnectedSliders(rendered))
        return { failure: "invalid control or binding", details: structureDetails(rendered) } as const;
      program = stripped;
    }
    if (!modelEvaluator(rendered, library, details)()) return { failure: "invalid starting calculation", details: details.slice(0, 30) } as const;
    const failure = contract && checkExperiment(rendered, library, contract);
    if (failure) return { failure, details: [failure] } as const;
    return { program, rendered };
  } catch (error) {
    return { failure: "invalid OpenUI program", details: [error instanceof Error ? error.message.slice(0, 2000) : "Parser exception"] } as const;
  }
}
