"use client";

import { useEffect, useState } from "react";

export default function GenerationPending({ question }: { question: string }) {
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    const started = Date.now();
    const timer = window.setInterval(() => setElapsed(Math.floor((Date.now() - started) / 1000)), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const status = elapsed >= 90
    ? "Still working on your explanation. You can cancel and try a different question."
    : elapsed >= 40
      ? "Some ideas take a little longer to turn into a working model."
      : "Creating a model and checking that the interaction works.";

  return (
    <section className="generation-pending" aria-labelledby="generation-title">
      <div className="generation-art" aria-hidden="true">
        <div className="generation-orbit orbit-one" />
        <div className="generation-orbit orbit-two" />
        <div className="generation-axis" />
        <span className="generation-node node-one" />
        <span className="generation-node node-two" />
        <span className="generation-node node-three" />
        <span className="generation-origin" />
      </div>
      <span className="eyebrow">A question becoming an experiment</span>
      <h2 id="generation-title">Making your idea interactive.</h2>
      <p className="generation-question">{question}</p>
      <p className="generation-status" role="status">{status}</p>
      <div className="generation-footnote">
        <p>Complex explanations can take a couple of minutes.</p>
        <p className="generation-timer" aria-live="off">
          <span>Elapsed</span>
          <time dateTime={`PT${elapsed}S`}>{Math.floor(elapsed / 60)}:{String(elapsed % 60).padStart(2, "0")}</time>
        </p>
      </div>
    </section>
  );
}
