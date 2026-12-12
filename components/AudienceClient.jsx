"use client";
import { useEffect, useMemo, useState } from "react";
import { tools, categories } from "../lib/data";
import { SHORTLIST_KEY, parseShortlist, toggleShortlist } from "../lib/product";
import {
  SAVED_COMPARISONS_KEY, ALERT_PREFS_KEY, TOPIC_PREFS_KEY, INTERESTS_KEY,
  NEWSLETTER_TOPICS, savedTools, parseSavedComparisons, addSavedComparison,
  comparisonPath, parseAlertPrefs, parseTopicPrefs, recommend, trackRetention,
} from "../lib/audience";
import NewsletterBox from "./NewsletterBox";

function read(key, parse, fallback) {
  try { return parse(localStorage.getItem(key)); } catch { return fallback; }
}
function write(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch {} }

export default function AudienceClient() {
  const [slugs, setSlugs] = useState([]);
  const [comparisons, setComparisons] = useState([]);
  const [alerts, setAlerts] = useState({ enabled: false, fields: [], slugs: [] });
  const [topics, setTopics] = useState([]);
  const [interests, setInterests] = useState([]);
  const [budget, setBudget] = useState("any");
  useEffect(() => {
    setSlugs(read(SHORTLIST_KEY, parseShortlist, []));
    setComparisons(read(SAVED_COMPARISONS_KEY, parseSavedComparisons, []));
    setAlerts(read(ALERT_PREFS_KEY, parseAlertPrefs, { enabled: false, fields: [], slugs: [] }));
    setTopics(read(TOPIC_PREFS_KEY, parseTopicPrefs, []));
    try { setInterests(JSON.parse(localStorage.getItem(INTERESTS_KEY) || "[]")); } catch {}
  }, []);
  const saved = useMemo(() => savedTools(tools, slugs), [slugs]);
  const recs = useMemo(() => recommend(tools, { savedSlugs: slugs, interests, budget }), [slugs, interests, budget]);
  function remove(slug) {
    const next = toggleShortlist(slugs, slug);
    setSlugs(next); write(SHORTLIST_KEY, next); trackRetention("watchlist_remove");
  }
  function saveComparison() {
    const next = addSavedComparison(comparisons, slugs.slice(0, 3));
    setComparisons(next); write(SAVED_COMPARISONS_KEY, next);
  }
  function toggleIn(list, value, set, key) {
    const next = list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
    set(next); write(key, next);
  }
  return (
    <div>
      <section aria-labelledby="saved-h">
        <h2 id="saved-h">Saved tools ({saved.length})</h2>
        {saved.length === 0 ? <p>No saved tools yet. Use Save on any tool card. Saved tools stay in this browser only, no account needed.</p> : (
          <ul>
            {saved.map((t) => (
              <li key={t.slug}>
                <a href={`/${t.slug}-review/`}>{t.name}</a> - {t.freeShort} - first paid {t.paidLabel}{" "}
                <button type="button" className="btn secondary" onClick={() => remove(t.slug)}>Remove</button>
              </li>
            ))}
          </ul>
        )}
        <p>
          <a className="btn" href="/stack-builder/">Open Stack Builder</a>{" "}
          {slugs.length >= 2 && <a className="btn secondary" href={comparisonPath(slugs.slice(0, 3))}>Compare first saved tools</a>}{" "}
          {slugs.length >= 2 && <button type="button" className="btn secondary" onClick={saveComparison}>Save this comparison</button>}
        </p>
        {comparisons.length > 0 && (
          <>
            <h3>Saved comparisons</h3>
            <ul>{comparisons.map((c) => (
              <li key={c.join(",")}><a href={comparisonPath(c)} onClick={() => trackRetention("saved_comparison_open")}>{c.join(" vs ")}</a></li>
            ))}</ul>
          </>
        )}
      </section>
      <section aria-labelledby="alerts-h">
        <h2 id="alerts-h">Change alerts</h2>
        <p>Opt in to alerts for verified pricing, free-plan, credit, commercial-use and card-requirement changes on your saved tools. Alerts are prepared only from confirmed official-source changes and are not sent without editorial approval.</p>
        <label>
          <input type="checkbox" checked={alerts.enabled} onChange={(e) => {
            const next = { ...alerts, enabled: e.target.checked, slugs };
            setAlerts(next); write(ALERT_PREFS_KEY, next);
            if (e.target.checked) trackRetention("alert_opt_in");
          }} /> Alert me about verified changes to my saved tools
        </label>
      </section>
      <section aria-labelledby="topics-h">
        <h2 id="topics-h">Newsletter topics</h2>
        <p>Choose topics for the weekly digest. Double opt-in, unsubscribe and suppression safeguards apply. No popups.</p>
        {NEWSLETTER_TOPICS.map((t) => (
          <label key={t} style={{ display: "block" }}>
            <input type="checkbox" checked={topics.includes(t)} onChange={() => toggleIn(topics, t, setTopics, TOPIC_PREFS_KEY)} /> {t}
          </label>
        ))}
        <NewsletterBox source="saved-page" />
      </section>
      <section aria-labelledby="recs-h">
        <h2 id="recs-h">Recommended for you</h2>
        <p>Based only on your saved tools and interests you select here. Nothing leaves this browser.</p>
        <label>Budget{" "}
          <select value={budget} onChange={(e) => setBudget(e.target.value)}>
            <option value="any">Any</option><option value="free">Free only</option><option value="cheap">Free or up to $20</option>
          </select>
        </label>
        <div>
          {(categories || []).map((c) => {
            const name = typeof c === "string" ? c : c.name;
            return (
              <label key={name} style={{ display: "inline-block", marginRight: 12 }}>
                <input type="checkbox" checked={interests.includes(name)} onChange={() => toggleIn(interests, name, setInterests, INTERESTS_KEY)} /> {name}
              </label>
            );
          })}
        </div>
        <ul>
          {recs.map(({ tool, reasons }) => (
            <li key={tool.slug}>
              <a href={`/${tool.slug}-review/`} onClick={() => trackRetention("recommendation_click")}>{tool.name}</a>
              <ul>{reasons.map((r) => <li key={r}>{r}</li>)}</ul>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
