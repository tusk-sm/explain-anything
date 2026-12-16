import { defineComponent, reactive, useIsStreaming, useStateField } from "@openuidev/react-lang";
import { useId } from "react";
import { z } from "zod";

const title = z.string().trim().min(1).max(100);
const stages = z.array(z.strictObject({
  label: title, detail: z.string().trim().min(1).max(360),
})).min(2).max(6);

export const Choice = defineComponent({
  name: "Choice",
  description: "Radio buttons for two to four alternatives. Bind selected to a declared zero-based numeric $variable used by an observable result.",
  props: z.object({ label: title, options: z.array(title).min(2).max(4), selected: reactive(z.number()) }),
  component: function ChoiceView({ props }) {
    const id = useId();
    const pending = useIsStreaming();
    const selected = useStateField(id, props.selected);
    return selected.isReactive && Number.isInteger(selected.value) && props.options[selected.value] ? (
      <fieldset className="model-choice" disabled={pending}>
        <legend>{props.label}</legend>
        {props.options.map((option, index) => (
          <label key={index}>
            <input type="radio" name={id} checked={index === selected.value} onChange={() => selected.setValue(index)} />
            {option}
          </label>
        ))}
      </fieldset>
    ) : null;
  },
});

export const ProcessChain = defineComponent({
  name: "ProcessChain",
  description: "An ordered process, left to right or top to bottom. Each step is {label, detail}. Clicking a step reveals what changes there. Bind selected to a declared zero-based numeric $variable, usually initialized to 0.",
  props: z.object({ title, steps: stages, selected: reactive(z.number()) }),
  component: function ProcessChainView({ props }) {
    const id = useId();
    const pending = useIsStreaming();
    const selected = useStateField(id, props.selected);
    const steps = stages.safeParse(props.steps);
    if (!steps.success) return pending ? null : <p className="note">This process could not be displayed.</p>;
    const active = steps.data[Number.isInteger(selected.value) ? selected.value : -1];
    if (!active || !selected.isReactive) return pending ? null : <p className="note">This process could not be displayed.</p>;
    return (
      <section className="process-chain" aria-labelledby={id}>
        <h4 id={id}>{props.title}</h4>
        <ol>
          {steps.data.map(({ label }, index) => (
            <li key={index}>
              <button type="button" aria-current={index === selected.value ? "step" : undefined}
                disabled={pending} onClick={() => selected.setValue(index)}>
                <span aria-hidden="true">{index + 1}.</span> {label}
              </button>
            </li>
          ))}
        </ol>
        <p aria-live={pending ? undefined : "polite"}>{active.detail}</p>
      </section>
    );
  },
});
