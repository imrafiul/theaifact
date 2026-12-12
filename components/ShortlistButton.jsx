"use client";

import { useEffect, useState } from "react";
import { SHORTLIST_KEY, parseShortlist, toggleShortlist } from "../lib/product";

export default function ShortlistButton({ slug, name }) {
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    try {
      setSaved(parseShortlist(localStorage.getItem(SHORTLIST_KEY)).includes(slug));
    } catch {}
  }, [slug]);
  function toggle() {
    try {
      const next = toggleShortlist(parseShortlist(localStorage.getItem(SHORTLIST_KEY)), slug);
      localStorage.setItem(SHORTLIST_KEY, JSON.stringify(next));
      setSaved(next.includes(slug));
    } catch {}
  }
  return (
    <button type="button" className="btn secondary" onClick={toggle} aria-pressed={saved}>
      {saved ? `Saved ${name}` : `Save ${name} to shortlist`}
    </button>
  );
}
