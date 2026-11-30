"use client";

import { useState } from "react";
import { ToolCard } from "./ToolCard";

export default function WhatsNew({ tools }) {
  const [expanded, setExpanded] = useState(false);
  const visible = expanded ? tools : tools.slice(0, 6);
  return (
    <section id="whats-new">
      <h2>What&apos;s new</h2>
      <p className="muted">
        New in the latest batch, added 29 Nov 2026. Facts checked 2026-11-29.
      </p>
      <div className="grid">
        {visible.map((t) => (
          <ToolCard key={t.slug} tool={t} />
        ))}
      </div>
      {tools.length > 6 && (
        <div className="center">
          <button
            className="btn secondary"
            onClick={() => setExpanded(!expanded)}
          >
            {expanded ? "Show less" : `See all ${tools.length}`}
          </button>
        </div>
      )}
    </section>
  );
}
