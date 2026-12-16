import {
  action, createLibrary, defineComponent, reactive,
  useIsStreaming, useStateField, useTriggerAction, type PromptOptions,
} from "@openuidev/react-lang";
import { useId } from "react";
import { z } from "zod";
import { Choice } from "@/components/process-chain";
import { LiveScene } from "@/components/live-scene";
import { MapView } from "@/components/map-view";
import { StepScene } from "@/components/step-scene";
import { mathFunctions } from "./model-functions";
import { localResetPlan } from "./program-validation";
import { projectileExample, springExample, waveExample } from "./samples";

const label = z.string().trim().min(1).max(100);
const format = new Intl.NumberFormat(undefined, { maximumFractionDigits: 3 });

const Note = defineComponent({
  name: "Note",
  description: "Plain-language explanation, assumptions or suggestion for what to try.",
  props: z.object({ text: z.string().trim().min(1).max(2000) }),
  component: ({ props }) => <p className="note">{props.text}</p>,
});

const Slider = defineComponent({
  name: "Slider",
  description: "Local numeric slider. Bind value to a declared numeric $variable within min and max. Use positive step. Use an empty unit string for unitless values.",
  props: z.object({
    label, unit: z.string().trim().max(100), min: z.number(), max: z.number(),
    step: z.number().positive(), value: reactive(z.number()),
  }),
  component: function SliderView({ props }) {
    const id = useId();
    const pending = useIsStreaming();
    const field = useStateField(id, props.value);
    const { min, max, step } = props;
    if (!field.isReactive || ![min, max, step, field.value].every(Number.isFinite)
      || min >= max || step > max - min || field.value < min || field.value > max) return null;
    return (
      <label className="slider" htmlFor={id}>
        <span>{props.label}{props.unit && <> <small>({props.unit})</small></>}</span>
        <output>{format.format(field.value)}</output>
        <input id={id} type="range" min={min} max={max} step={step}
          value={field.value} disabled={pending}
          onChange={(event) => field.setValue(event.currentTarget.valueAsNumber)} />
      </label>
    );
  },
});

const ResetButton = defineComponent({
  name: "ResetButton",
  description: "A local reset button. Only @Reset steps are accepted. Prefer @Reset($variable, ...) for multiple variables.",
  props: z.object({ label, action: action() }),
  component: function ResetView({ props }) {
    const trigger = useTriggerAction();
    const pending = useIsStreaming();
    const plan = localResetPlan.safeParse(props.action);
    if (!plan.success) return null;
    return <button type="button" disabled={pending} onClick={() => void trigger("", undefined, plan.data)}>{props.label}</button>;
  },
});

const blocks = z.array(z.union([
  Note.ref, Slider.ref, Choice.ref, LiveScene.ref, StepScene.ref, MapView.ref, ResetButton.ref,
])).min(1).max(12);

const Experiment = defineComponent({
  name: "Experiment",
  description: "Root of every answer. Arrange a short explanation, the live scene, its controls and a note on what to watch.",
  props: z.object({ title: label, topic: z.enum(["neutral", "physics", "math", "history", "biology", "economics", "technology"]), blocks }),
  component: ({ props, renderNode }) => (
    <div className="experiment" data-topic={props.topic}>
      <h3>{props.title}</h3>
      {renderNode(props.blocks)}
    </div>
  ),
});

export const library = createLibrary({
  id: "explain-anything-live-v10",
  root: "Experiment",
  components: [Experiment, Note, Slider, Choice, LiveScene, StepScene, MapView, ResetButton],
  functions: mathFunctions,
});

export const promptOptions = {
  bindings: true,
  toolCalls: false,
  builtinFunctions: true,
  examples: [projectileExample, waveExample, springExample],
  additionalRules: [
    "Write the Experiment root first. No Query, Mutation, URLs or outbound actions. ResetButton accepts only @Reset.",
    "Center the answer on one LiveScene that shows the actual mechanism moving: the thing that travels, rotates, oscillates, spreads, fills or collides. Draw recognisable objects (a Sun and an Earth, a pendulum bob and the floor, a wave and the molecules it shakes) with text labels on the canvas. Animate with formulas of the time variable using real physics or real proportions, and say what the scale is (e.g. 1 px = 1 million km, time sped up 60x).",
    "Every Slider or Choice $variable must appear in at least one LiveScene object expression and visibly change the animation. Add controls only for meaningful physical parameters (speed, length, latitude, frequency, medium...). If two alternatives are already shown side-by-side, do not add a Choice between them. Do not add sliders for animation playback speed or timeline scrubbing: those controls are already built in. Do not show the same number as a slider and nothing else.",
    "Declare editable defaults as $name = number, including the time variable ($t = 0). Every Slider passes a direct $name as its last argument and its default lies within min..max. Reset with @Reset($t, $other...). $names are ONLY for numbers the user edits; never assign a formula to a $name. For derived values use a plain name without $, e.g. step = @Clamp(@Floor($t), 0, 7) or mid = (lo + hi) / 2, then reference it in object expressions.",
    "Canvas is 400 x 240, origin top-left, y grows downward. Keep important objects inside it. Use @Sin/@Cos (radians), @Sqrt, @Pow, @Clamp, @Wave and arithmetic including % for looping. Ternary a ? b : c is allowed.",
    "To draw a function curve, sample it: path points @Each(@Range(0, 10, 81), x, {x: 40 + 32 * x, y: 200 - 15 * @Sqrt(x)}). Add axis lines, a few labeled ticks and axis names as text objects. Animating a small circle moving along the curve with time makes the process visible.",
    "For many small moving things (molecules, droplets, grains), draw the container as a rect and use dots with @GasMolecules(x0, y0, width, height, count, speed, $t, seed). Pick any seed once and keep it fixed; bind speed to a slider when the question is about heating, pressure or diffusion. Do not list particles one by one.",
    "For step-by-step processes no formula can express (sorting, searching, spreading, queues), write the states yourself as data, e.g. frames = [[5,3,8],[3,5,8],[3,5,8]] with at most 12 frames (frame length matches the object count, up to 25), and index them with frames[@Clamp(@Floor($t), 0, N - 1)][i] where N is the frame count and i the object index. Arrays support arr[i] and arr.length. You may compute the steps yourself, but they must be exactly correct: wrong steps teach wrong ideas. Draw up to 8 indexed objects either as separate rects or with @Each([0, 1, 2], i, {...}) as the whole objects list. Set duration to the frame count so each second shows one step. Frames are fixed data, so no Slider can change what happens in them: for step-by-step scenes the interaction is scrubbing the timeline, and you must NOT add parameter sliders at all. To compare scenarios, use a Choice with a separate frame list per option and index them as frameSets[$choice][@Clamp(@Floor($t), 0, N - 1)][i].",
    "Make important objects directly manipulable when that teaches the idea. A circle or rect can be dragged: add dragX: \"$px\" and/or dragY: \"$py\" and bind its position directly to the same variables (x: $px, y: $py) so it follows the pointer; other objects then react through formulas of $px. Declare drag variables like any other ($px = 150). Dragging is clamped to the canvas; add dragXMin/dragXMax/dragYMin/dragYMax when the object physically cannot go everywhere (a mass must not cross the wall it is attached to). Formulas over drag variables must stay valid across the whole drag range: clamp lengths, wavelengths, denominators and roots with @Clamp or @Max([floor, expr]) (note: Max and Min take one array), because a dragged variable can reach any value the bounds allow and an invalid input removes the whole scene. Examples worth dragging: a mass on a spring, a weight on a lever, a charge near a field, the object whose position IS the question.",
    "Any object can be clickable: add click: \"$part\" and clickValue: 2 so tapping it sets $part to 2. Use this instead of a Choice when picking a part of the thing itself (a bone in the ear, a stage in a cycle, a layer in a wall): highlight the selected part with opacity or color ternaries on $part. A Choice bound to the same variable still works and shows the selection; prefer clicking for spatially small scenes.",
    "When geography is the subject (where a place is, why its position matters, routes, distances), use a MapView with real coordinates instead of drawing a schematic map on the canvas. A LiveScene can still appear in the same answer for the mechanism. Maps need the internet; say so in a Note if the map is essential.",
    "When nothing needs to move (anatomy, device structure, a cycle of stages), a still labeled diagram is honest: draw the parts as shapes with text labels and let a Choice highlight one part at a time through opacity or color, e.g. opacity: $part == 0 ? 1 : 0.25. Time may then stay unused - that is fine.",
    "For spatial grids (spreading, diffusion, neighbors), place cells in a loop: @Each(@Range(0, 15, 16), i, {kind: \"rect\", x: 40 + (i % 4) * 55, y: 40 + @Floor(i / 4) * 45, w: 50, h: 40, ...}) gives a 4 x 4 grid. Cell colors can come from frame data with nested ternaries: frames[step][i] == 0 ? \"muted\" : \"rose\". Keep grids small (at most 25 cells) and few frames: every number must be correct because you computed it.",
    "Text objects may build dynamic labels with concatenation, e.g. \"step \" + (1 + @Floor($t)) + \" of 8\". Text Notes: one short paragraph answering the question, then one Note saying exactly what to try and what to watch. No walls of text, no tabs, no metric cards, no invented units. If the honest answer is a correction (e.g. something does not swing forever), show why in the animation.",
  ],
} satisfies PromptOptions;
