"use client";

import { useState } from "react";
import { comparePath } from "../lib/product";

export default function ComparePicker({ tools }) {
  const [a, setA] = useState("chatgpt");
  const [b, setB] = useState("claude");
  const [c, setC] = useState("");

  const [error, setError] = useState("");
  function go() {
    const path = comparePath(a, b, c);
    if (!path) { setError("Pick two different tools to compare."); return; }
    window.location.href = path;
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
      {error && <p role="alert">{error}</p>}
      <p className="muted">The comparison URL is shareable: it names the tools being compared.</p>
    </section>
  );
}
