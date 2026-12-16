import { defineComponent, useIsStreaming } from "@openuidev/react-lang";
import { useEffect, useState } from "react";
import { stepHeading, stepSceneProps } from "@/lib/step-scene";

const radii = { small: 8, medium: 12, large: 19 };

export const StepScene = defineComponent({
  name: "StepScene",
  description: "A user-controlled sequence of visible states, drawn from literal data.",
  props: stepSceneProps,
  component: function StepSceneView({ props }) {
    const streaming = useIsStreaming();
    const [step, setStep] = useState(0);
    const [playing, setPlaying] = useState(false);
    const { model, caption, title } = props;
    const last = model.frames.length - 1;
    const index = Math.min(step, last);
    const active = playing && index < last && !streaming;
    useEffect(() => {
      if (!active) return;
      const next = window.setTimeout(() => setStep(index + 1), 850);
      return () => window.clearTimeout(next);
    }, [active, index]);
    const seek = (value: number) => {
      setPlaying(false);
      setStep(value);
    };
    const frame = model.frames[index];
    const tokens = model.kind === "sequence" ? model.frames.flatMap(({ rows }) => rows.flat()) : [];
    const columns = model.kind === "sequence" ? Math.max(...model.frames.flatMap(({ rows }) => rows.map((row) => row.length))) : 1;
    const tokenWidth = Math.max(3, ...tokens.map(({ value }) => [...value].length + 2));
    return (
      <figure className="visual step-scene">
        <h4>{title}</h4>
        <div className="step-board">
          {model.kind === "sequence" ? <div className="step-sequence" role="region" aria-label={title} tabIndex={0}
            style={{ gridTemplateColumns: `repeat(${columns}, minmax(${tokenWidth}ch, 1fr))` }}>
            {model.frames[index].rows.map((row, i) => (
            <section key={i} className="step-lane" aria-label={model.lanes[i]}>
              <strong>{model.lanes[i]}</strong>
              <ul>
                {row.length ? row.map((token, j) => (
                  <li key={j} data-highlight={token.highlight || undefined} data-muted={token.muted || undefined}>{token.value}</li>
                )) : <li className="step-empty">—</li>}
              </ul>
            </section>
          ))}</div> : <>
            <svg viewBox="0 0 400 240" role="img" aria-label={frame.detail}>
              {model.frames[index].poses.map(({ x, y }, i) => {
                const actor = model.actors[i];
                const heading = stepHeading(model, index, i);
                const radius = radii[actor.size ?? "medium"];
                return (
                  <g className={`step-actor live-${actor.color}`} key={i} style={{ transform: `translate(${x * 4}px, ${y * 4}px)` }}>
                    <title>{actor.label}</title>
                    <g style={{ transform: `rotate(${heading ?? 0}deg)` }}>
                      {actor.kind === "body" ? <circle r={radius} />
                        : actor.kind === "vehicle" ? <rect x={-radius} y={-radius * 0.6} width={radius * 2} height={radius * 1.2} rx={3} />
                          : <path d={`M0 ${-radius} L${radius} 0 L0 ${radius} L${-radius} 0 Z`} />}
                      {heading !== undefined && <path className="step-heading" d={`M0 0 H${radius - 2}`} />}
                    </g>
                  </g>
                );
              })}
            </svg>
            <ul className="step-legend">
              {model.actors.map(({ label, color }, i) => <li key={i} className={`live-${color}`}>{label}</li>)}
            </ul>
          </>}
        </div>
        <div className="step-description" aria-live={active ? "off" : "polite"}>
          <strong>{frame.title}</strong>
          <p>{frame.detail}</p>
        </div>
        <div className="step-controls">
          <button type="button" aria-label={active ? "Pause" : "Play"} aria-pressed={active} disabled={streaming}
            onClick={() => {
              if (!active && index === last) setStep(0);
              setPlaying(!active);
            }}>{active ? "❚❚" : "▶"}</button>
          <button type="button" aria-label="Previous step" disabled={streaming || index === 0} onClick={() => seek(index - 1)}>←</button>
          <input type="range" aria-label="Step" aria-valuetext={frame.title} min={0} max={last} step={1} value={index}
            disabled={streaming} onChange={(event) => seek(event.currentTarget.valueAsNumber)} />
          <button type="button" aria-label="Next step" disabled={streaming || index === last} onClick={() => seek(index + 1)}>→</button>
          <output>{index + 1} / {last + 1}</output>
        </div>
        <figcaption>{caption}</figcaption>
      </figure>
    );
  },
});
