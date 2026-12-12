"use client";

import { useEffect, useState } from "react";

const ROWS = [
  ["Free plan", "freeShort"],
  ["First paid plan", "paidLabel"],
  ["Commercial use on free", "commLabel"],
  ["Card required for free", "cardLabel"],
  ["Best for", "bestFor"],
  ["The catch", "catchText"],
  ["Category", "category"],
  ["Facts checked", "lastChecked"],
];

export default function CompareCustomClient({ tools }) {
  const [list, setList] = useState(null);
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const slugs = [q.get("a"), q.get("b"), q.get("c")].filter(Boolean);
    const bySlug = Object.fromEntries(tools.map((t) => [t.slug, t]));
    setList([...new Set(slugs)].map((s) => bySlug[s]).filter(Boolean));
  }, [tools]);
  if (!list) return <p>Loading comparison.</p>;
  if (list.length < 2)
    return (
      <>
        <h1>Comparison not found</h1>
        <p>Pick two or three tools. <a href="/compare/">Back to comparisons</a>.</p>
      </>
    );
  return (
    <>
      <h1>{list.map((t) => t.name).join(" vs ")}</h1>
      <p className="muted">Shareable comparison. Facts from the verified catalog; verify prices on official pages.</p>
      <h2>Fact table</h2>
      <table>
        <thead>
          <tr><th>Fact</th>{list.map((t) => <th key={t.slug}>{t.name}</th>)}</tr>
        </thead>
        <tbody>
          {ROWS.map(([label, key]) => (
            <tr key={key}>
              <td>{label}</td>
              {list.map((t) => <td key={t.slug}>{t[key] || "Not stated"}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
      {list.map((t) => (
        <p key={t.slug}><a className="btn" href={`/${t.slug}-review/`}>Full facts: {t.name}</a></p>
      ))}
    </>
  );
}
