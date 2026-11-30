"use client";

import { useMemo, useState } from "react";
import { ToolCard } from "./ToolCard";

const PAGE = 24;

export default function DirectoryBrowser({ tools, categories }) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("All");
  const [freeOnly, setFreeOnly] = useState(false);
  const [commercialOk, setCommercialOk] = useState(false);
  const [shown, setShown] = useState(PAGE);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return tools.filter((t) => {
      if (category !== "All" && t.category !== category) return false;
      if (freeOnly && !t.hasFree) return false;
      if (
        commercialOk &&
        !(t.commStatus === "yes" || t.commStatus === "yes-caveat")
      )
        return false;
      if (
        q &&
        !`${t.name} ${t.tagline} ${t.bestFor} ${t.category}`
          .toLowerCase()
          .includes(q)
      )
        return false;
      return true;
    });
  }, [tools, query, category, freeOnly, commercialOk]);

  const visible = filtered.slice(0, shown);
  const total = filtered.length;

  function resetShown() {
    setShown(PAGE);
  }

  return (
    <section id="directory">
      <h2>Directory</h2>
      <div className="search-row">
        <input
          type="search"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            resetShown();
          }}
          placeholder={`Search ${tools.length} tools`}
          aria-label="Search tools"
        />
        <select
          value={category}
          onChange={(e) => {
            setCategory(e.target.value);
            resetShown();
          }}
          aria-label="Filter by category"
        >
          <option value="All">All categories</option>
          {categories.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <label>
          <input
            type="checkbox"
            checked={freeOnly}
            onChange={(e) => {
              setFreeOnly(e.target.checked);
              resetShown();
            }}
          />{" "}
          Free plan only
        </label>
        <label>
          <input
            type="checkbox"
            checked={commercialOk}
            onChange={(e) => {
              setCommercialOk(e.target.checked);
              resetShown();
            }}
          />{" "}
          Commercial use on free
        </label>
      </div>
      <p className="muted">
        Showing {visible.length} of {total} tools.
      </p>
      <div className="grid">
        {visible.map((t) => (
          <ToolCard key={t.slug} tool={t} />
        ))}
      </div>
      {total === 0 && <p>No tools match those filters.</p>}
      {total > shown && (
        <div className="center">
          <button className="btn" onClick={() => setShown(shown + PAGE)}>
            Show more
          </button>{" "}
          <button
            className="btn secondary"
            onClick={() => setShown(total)}
          >
            Show all {total}
          </button>
        </div>
      )}
    </section>
  );
}
