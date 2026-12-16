import { defineComponent, reactive, useIsStreaming, useStateField } from "@openuidev/react-lang";
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { z } from "zod";
import { sceneMeasurement } from "@/lib/experiment-check";
import { liveHeight, liveObjects, liveTiming, liveWidth, objectBounds, type LiveObject } from "@/lib/live-scene";

const label = z.string().trim().min(1).max(100);

function fitSceneLabels(svg: SVGSVGElement) {
  const padding = 6;
  const gap = 3;
  const labels = [...svg.querySelectorAll<SVGTextElement>("text.live-text")].filter((node) => node.getAttribute("opacity") !== "0");
  const boxes = labels.map((node) => node.getBBox());
  const placed: Array<{ x: number; y: number; width: number; height: number }> = [];
  for (const [index, node] of labels.entries()) {
    const box = boxes[index];
    const width = Math.min(box.width, liveWidth - 2 * padding);
    const scale = box.width ? width / box.width : 1;
    const x = Math.max(padding, Math.min(box.x, liveWidth - padding - width));
    const bottom = liveHeight - padding - box.height;
    const top = Math.max(padding, Math.min(box.y, bottom));
    const neighbours = placed.filter((other) => x < other.x + other.width + gap && x + width + gap > other.x);
    const candidates = [top, ...neighbours.flatMap((other) => [other.y + other.height + gap, other.y - box.height - gap])];
    const y = candidates.filter((candidate) => candidate >= padding && candidate <= bottom
      && neighbours.every((other) => candidate + box.height + gap <= other.y || candidate >= other.y + other.height + gap))
      .sort((a, b) => Math.abs(a - top) - Math.abs(b - top))[0] ?? top;
    placed.push({ x, y, width, height: box.height });
    const transform = `translate(${x - box.x * scale} ${y - box.y}) scale(${scale} 1)`;
    if (node.getAttribute("transform") !== transform) node.setAttribute("transform", transform);
  }
}

function Shape({ object }: { object: LiveObject }) {
  const filled = ("fill" in object && object.fill) || object.kind === "dots";
  const className = `live-${object.color ?? "ink"}${filled ? " live-fill" : ""}`;
  const common = {
    className, opacity: object.opacity, "data-shape-id": object.id,
    strokeWidth: object.kind === "text" || object.kind === "dots" ? undefined : object.width,
    strokeDasharray: object.kind !== "text" && "dashed" in object && object.dashed ? "6 4" : undefined,
  };
  switch (object.kind) {
    case "circle": return <circle {...common} cx={object.x} cy={object.y} r={object.r} />;
    case "rect": return <rect {...common} x={object.x} y={object.y} width={object.w} height={object.h} rx={2} />;
    case "path": {
      const d = object.points.map(({ x, y }, i) => `${i ? "L" : "M"}${x} ${y}`).join("") + (object.closed ? "Z" : "");
      return <path {...common} d={d} />;
    }
    case "dots": return <g data-shape-id={object.id} className={className} opacity={object.opacity}>
      {object.points.map(({ x, y }, i) => <circle key={i} cx={x} cy={y} r={object.r} />)}
    </g>;
    case "text": return <text data-shape-id={object.id} className={`live-text ${className}`} opacity={object.opacity} x={object.x} y={object.y}
      fontSize={object.size ?? 13} textAnchor={object.anchor ?? "start"}>{object.text}</text>;
    case "line": {
      const { x1, y1, x2, y2 } = object;
      const length = Math.hypot(x2 - x1, y2 - y1);
      const head = Math.min(10, length / 2) + (object.width ?? 2);
      const ux = length ? (x2 - x1) / length : 0, uy = length ? (y2 - y1) / length : 0;
      return <g {...common}>
        <line x1={x1} y1={y1} x2={x2} y2={y2} />
        {object.arrow && length > 0 && <path className="live-fill" strokeDasharray="none"
          d={`M${x2} ${y2}L${x2 - head * ux + head * 0.5 * uy} ${y2 - head * uy - head * 0.5 * ux}L${x2 - head * ux - head * 0.5 * uy} ${y2 - head * uy + head * 0.5 * ux}Z`} />}
      </g>;
    }
  }
}

function useVarAccess(varName: string | undefined) {
  const binding = useMemo(() => varName
    ? { __reactive: "assign" as const, target: varName, expr: { k: "StateRef" as const, n: "$value" } }
    : undefined, [varName]);
  // The crafted binding replicates what reactive() props carry; cast isolates the SDK boundary.
  const field = useStateField<number>(varName ?? "unused", binding as unknown as number);
  return varName && field.isReactive ? field : null;
}

function InteractiveShape({ object, svgRef, disabled, hitSize }: {
  object: LiveObject; svgRef: React.RefObject<SVGSVGElement | null>; disabled: boolean; hitSize: number;
}) {
  const dragX = "dragX" in object ? object.dragX : undefined;
  const dragY = "dragY" in object ? object.dragY : undefined;
  const click = "click" in object ? object.click : undefined;
  const clickValue = "clickValue" in object ? object.clickValue : undefined;
  const fieldX = useVarAccess(dragX);
  const fieldY = useVarAccess(dragY);
  const fieldClick = useVarAccess(click);
  const gesture = useRef<{ id: number; x: number; y: number; offsetX: number; offsetY: number; moved: boolean } | null>(null);
  if (disabled || (!dragX && !dragY && !click)) return <g pointerEvents="none"><Shape object={object} /></g>;
  const bounds = (axis: "X" | "Y") => {
    const lo = axis === "X" ? "dragXMin" : "dragYMin";
    const hi = axis === "X" ? "dragXMax" : "dragYMax";
    return [lo in object ? Number(object[lo as keyof typeof object]) : 0,
      hi in object ? Number(object[hi as keyof typeof object]) : axis === "X" ? liveWidth : liveHeight];
  };
  const setCoordinate = (axis: "X" | "Y", value: number) => {
    const [lo, hi] = bounds(axis);
    (axis === "X" ? fieldX : fieldY)?.setValue(Math.round(Math.min(hi, Math.max(lo, value)) * 100) / 100);
  };
  const point = (event: React.PointerEvent) => {
    const svg = svgRef.current;
    const matrix = svg?.getScreenCTM();
    if (!svg || !matrix) return null;
    const p = svg.createSVGPoint();
    p.x = event.clientX; p.y = event.clientY;
    return p.matrixTransform(matrix.inverse());
  };
  const axis = dragX ? "X" : "Y";
  const field = dragX ? fieldX : fieldY;
  const [min, max] = bounds(axis);
  const dragging = Boolean(dragX || dragY);
  const label = ("label" in object && object.label) || (object.kind === "text" ? object.text : dragging ? "Move object" : "Activate object");
  const activate = () => { if (fieldClick && clickValue !== undefined) fieldClick.setValue(clickValue); };
  const box = objectBounds(object);
  return <g className="live-interactive" data-object-id={object.id} tabIndex={0}
    role={dragging ? dragX && dragY ? "group" : "slider" : "button"}
    aria-label={label}
    aria-valuemin={dragging && !(dragX && dragY) ? min : undefined}
    aria-valuemax={dragging && !(dragX && dragY) ? max : undefined}
    aria-valuenow={dragging && !(dragX && dragY) ? field?.value : undefined}
    aria-orientation={dragging && !(dragX && dragY) ? dragX ? "horizontal" : "vertical" : undefined}
    style={{ cursor: dragging ? "grab" : "pointer", touchAction: dragging ? "none" : "manipulation", pointerEvents: "all" }}
    onKeyDown={(event) => {
      if (!dragging && ["Enter", " "].includes(event.key)) { event.preventDefault(); activate(); return; }
      const horizontal = ["ArrowLeft", "ArrowRight"].includes(event.key);
      const vertical = ["ArrowUp", "ArrowDown"].includes(event.key);
      const selectedAxis = horizontal ? "X" : vertical ? "Y" : axis;
      const selectedField = selectedAxis === "X" ? fieldX : fieldY;
      if (!dragging || !selectedField || !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) return;
      event.preventDefault();
      const [lo, hi] = bounds(selectedAxis);
      const delta = ["ArrowLeft", "ArrowUp"].includes(event.key) ? -1 : 1;
      setCoordinate(selectedAxis, event.key === "Home" ? lo : event.key === "End" ? hi
        : selectedField.value + delta * (hi - lo) / (event.shiftKey ? 10 : 100));
    }}
    onPointerDown={(event) => {
      if (event.button !== 0 || gesture.current) return;
      const p = point(event);
      if (!p) return;
      event.preventDefault();
      event.currentTarget.focus();
      event.currentTarget.setPointerCapture(event.pointerId);
      gesture.current = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false,
        offsetX: p.x - (fieldX?.value ?? p.x), offsetY: p.y - (fieldY?.value ?? p.y) };
    }}
    onPointerMove={(event) => {
      const start = gesture.current;
      if (!start || start.id !== event.pointerId) return;
      start.moved ||= Math.hypot(event.clientX - start.x, event.clientY - start.y) >= 5;
      const p = point(event);
      if (!p) return;
      if (fieldX) setCoordinate("X", p.x - start.offsetX);
      if (fieldY) setCoordinate("Y", p.y - start.offsetY);
    }}
    onPointerUp={(event) => {
      if (gesture.current?.id !== event.pointerId) return;
      const moved = gesture.current.moved;
      gesture.current = null;
      event.currentTarget.releasePointerCapture(event.pointerId);
      if (!moved) activate();
    }}
    onPointerCancel={() => { gesture.current = null; }}
    onLostPointerCapture={() => { gesture.current = null; }}>
    <title>{label}</title>
    <rect className="live-hit-target" x={box.x - Math.max(0, (hitSize - box.w) / 2)}
      y={box.y - Math.max(0, (hitSize - box.h) / 2)} width={Math.max(hitSize, box.w)} height={Math.max(hitSize, box.h)} />
    <Shape object={object} />
  </g>;
}

export const LiveScene = defineComponent({
  name: "LiveScene",
  description: "Animated 400x240 canvas (y grows downward) that plays automatically. Every numeric field of an object may be an expression of the declared time variable and slider variables, e.g. {kind: \"circle\", x: 60 + 30 * $t, y: 120, r: 8, color: \"orange\", fill: true}. Kinds: circle{x,y,r}, rect{x,y,w,h}, line{x1,y1,x2,y2,arrow?}, path{points:[{x,y}],closed?} (use @Wave for sine waves, or sample any formula with @Each(@Range(a,b,n), x, {x:…, y:…})), dots{points:[{x,y}],r} for many small filled circles (use @GasMolecules for moving particles), text{x,y,text,size?,anchor?}. Optional style: color (ink, muted, blue, orange, green, purple, teal, rose), fill, dashed, width, opacity. Time $t runs from 0 to duration (in the stated unit) and loops; speed is time units per real second, so duration / speed is the loop length in seconds (0.5-120). Built-in play/pause and time scrubber. Objects can be directly manipulable, and this is preferred over sliders when position is the variable: circle and rect support dragX: \"$px\" and/or dragY: \"$py\" (dragging writes the canvas coordinate into the variable; bind the object's own x/y directly to the same variable so it follows the pointer, and declare the variable as usual), lines and paths also support dragging when every point translates with the bound variable; and every kind except dots supports click: \"$var\" with clickValue: n (tapping sets the variable, e.g. picking a part of a diagram). Caption is the text equivalent of what the animation shows.",
  props: z.object({
    title: label, objects: liveObjects, time: reactive(z.number()),
    duration: z.number().positive(), unit: z.string().trim().min(1).max(20), speed: z.number().positive(),
    caption: z.string().trim().min(1).max(400),
    measurement: sceneMeasurement.optional(),
    playback: z.boolean().optional(),
  }),
  component: function LiveSceneView({ props }) {
    const id = useId();
    const svgRef = useRef<SVGSVGElement>(null);
    const [hitSize, setHitSize] = useState(44);
    const observeSvg = useCallback((svg: SVGSVGElement | null) => {
      svgRef.current = svg;
      if (!svg) return;
      const observer = new ResizeObserver(() => {
        const width = svg.getBoundingClientRect().width;
        if (width > 0) setHitSize(44 * liveWidth / width);
      });
      observer.observe(svg);
      return () => observer.disconnect();
    }, []);
    const time = useStateField(id, props.time);
    const streaming = useIsStreaming();
    const [playing, setPlaying] = useState(() =>
      typeof window === "undefined" || !window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    const latest = useRef({ value: time.value, set: time.setValue });
    latest.current = { value: time.value, set: time.setValue };
    const timing = liveTiming.safeParse(props);
    const { duration, speed } = timing.success ? timing.data : { duration: 1, speed: 1 };
    const active = props.playback !== false && playing && !streaming && timing.success && time.isReactive;

    useEffect(() => {
      if (!active) return;
      let frame = 0, last = performance.now(), pending = 0;
      const tick = (now: number) => {
        pending += (now - last) / 1000;
        last = now;
        if (pending >= 1 / 30) {
          const current = Number.isFinite(latest.current.value) ? latest.current.value : 0;
          latest.current.set(Number(((current + pending * speed) % duration).toPrecision(8)));
          pending = 0;
        }
        frame = requestAnimationFrame(tick);
      };
      frame = requestAnimationFrame(tick);
      return () => cancelAnimationFrame(frame);
    }, [active, duration, speed]);

    useLayoutEffect(() => {
      if (svgRef.current) fitSceneLabels(svgRef.current);
    });

    const objects = liveObjects.safeParse(props.objects);
    const reading = props.measurement ? sceneMeasurement.safeParse(props.measurement) : undefined;
    if (!objects.success || !timing.success || !time.isReactive || !Number.isFinite(time.value) || reading?.success === false)
      return streaming ? null : <p className="note">This animation could not be displayed.</p>;
    const format = new Intl.NumberFormat(undefined, { maximumSignificantDigits: 3 });
    const now = `${format.format(time.value)} ${props.unit}`;
    return (
      <figure className="visual live-scene">
        <h4>{props.title}</h4>
        <svg ref={observeSvg} viewBox={`0 0 ${liveWidth} ${liveHeight}`} role="group" aria-label={props.caption}>
          <rect className="live-canvas" width={liveWidth} height={liveHeight} />
          {objects.data.map((object, i) => <InteractiveShape key={object.id ?? i} object={object} svgRef={svgRef} disabled={streaming} hitSize={hitSize} />)}
        </svg>
        {props.playback !== false && <div className="live-controls">
          <button type="button" onClick={() => setPlaying(!playing)} disabled={streaming} aria-pressed={playing}>
            {playing ? "❚❚ Pause" : "▶ Play"}
          </button>
          <input type="range" aria-label="Time" aria-valuetext={now} min={0} max={duration} step={duration / 200}
            value={Math.min(duration, Math.max(0, time.value))} disabled={streaming}
            onChange={(event) => { setPlaying(false); time.setValue(event.currentTarget.valueAsNumber); }} />
          <output>{now}</output>
        </div>}
        {reading?.success && <output className="live-measurement">
          {reading.data.label} · {format.format(reading.data.value)} {reading.data.unit}
        </output>}
        <figcaption>{props.caption}</figcaption>
      </figure>
    );
  },
});
