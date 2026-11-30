"use client";

import { useState } from "react";

export default function ComparePicker({ tools }) {
  const [a, setA] = useState("chatgpt");
  const [b, setB] = useState("claude");
  const [c, setC] = useState("");

  function go() {
    if (!a || !b || a === b) return;
    const parts = c && c !== a && c !== b ? [a, b, c] : [a, b];
    window.location.href = `/compare/${parts.join("-vs-")}/`;
  }

  function options(exclude) {
    return tools
      .filter((t) => t.slug !== exclude)
      .map((t) => (
        <option key={t.slug} value={t.slug}>
          {t.name}
        </option>
      ));
  }

  return (
    <section>
      <h2>Compare any tools</h2>
      <div className="form-field">
        <label htmlFor="cmp-a">First tool</label>
        <select
          id="cmp-a"
          value={a}
          onChange={(e) => setA(e.target.value)}
        >
          {options("")}
        </select>
      </div>
      <div className="form-field">
        <label htmlFor="cmp-b">Second tool</label>
        <select
          id="cmp-b"
          value={b}
          onChange={(e) => setB(e.target.value)}
        >
          {options(a)}
        </select>
      </div>
      <div className="form-field">
        <label htmlFor="cmp-c">Third tool (optional)</label>
        <select
          id="cmp-c"
          value={c}
          onChange={(e) => setC(e.target.value)}
        >
          <option value="">No third tool</option>
          {tools
            .filter((t) => t.slug !== a && t.slug !== b)
            .map((t) => (
              <option key={t.slug} value={t.slug}>
                {t.name}
              </option>
            ))}
        </select>
      </div>
      <button className="btn" onClick={go}>
        Compare
      </button>
    </section>
  );
}
