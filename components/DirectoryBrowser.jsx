"use client";

import { useMemo, useState } from "react";
import { ToolCard } from "./ToolCard";
import { directoryFilter } from "../lib/product";

const PAGE = 24;

export default function DirectoryBrowser({ tools, categories }) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("All");
  const [freeOnly, setFreeOnly] = useState(false);
  const [commercialOk, setCommercialOk] = useState(false);
  const [noCard, setNoCard] = useState(false);
  const [sort, setSort] = useState("default");
  const [shown, setShown] = useState(PAGE);

  const filtered = useMemo(
    () => directoryFilter(tools, { query, category, freeOnly, commercialOk, noCard, sort }),
    [tools, query, category, freeOnly, commercialOk, noCard, sort]
  );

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
        <label>
          <input
            type="checkbox"
            checked={noCard}
            onChange={(e) => {
              setNoCard(e.target.checked);
              resetShown();
            }}
          />{" "}
          No card required
        </label>
        <select
          value={sort}
          onChange={(e) => {
            setSort(e.target.value);
            resetShown();
          }}
          aria-label="Sort tools"
        >
          <option value="default">Sort: featured</option>
          <option value="name">Sort: name A to Z</option>
          <option value="cheapest">Sort: cheapest paid plan</option>
          <option value="checked">Sort: recently checked</option>
        </select>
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
