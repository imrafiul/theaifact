"use client";
import { useMemo, useState } from "react";
import {
  commercialVerdict, commercialSearch, subscriptionCost,
  API_MODELS, apiComparison, alternativeFinder, trackEvent, ANALYTICS_EVENTS,
} from "../lib/interactive-tools";

const money = (n) => "$" + n.toFixed(2);

export function CommercialUseChecker({ tools, categories }) {
  const [query, setQuery] = useState("");
  const [level, setLevel] = useState("all");
  const [category, setCategory] = useState("all");
  const results = useMemo(
    () => commercialSearch(tools, { query, level, category }).slice(0, 60),
    [tools, query, level, category]
  );
  return (
    <div>
      <div className="search-row" role="search">
        <input type="search" aria-label="Search tools" placeholder="Search a tool, for example Canva" value={query}
          onChange={(e) => { setQuery(e.target.value); trackEvent(ANALYTICS_EVENTS.commercialUseSearch); }} />
        <select aria-label="Commercial use status" value={level} onChange={(e) => setLevel(e.target.value)}>
          <option value="all">All statuses</option>
          <option value="permitted">Permitted on free</option>
          <option value="restricted">Restricted or paid only</option>
          <option value="not-permitted">Not permitted on free</option>
          <option value="unknown">Unknown</option>
        </select>
        <select aria-label="Category" value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="all">All categories</option>
          {categories.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
      </div>
      <p className="meta">Unknown means we could not verify permission. It is never approval. Always check the official terms before selling work made with a tool.</p>
      <div className="grid">
        {results.map((t) => {
          const v = commercialVerdict(t);
          return (
            <article className="card" key={t.slug}>
              <h3><a href={`/${t.slug}-review/`}>{t.name}</a></h3>
              <p className="facts"><b>{v.label}</b></p>
              <p className="facts">{t.commLabel}</p>
              <p className="meta">Checked {t.lastChecked}. <a href={t.officialUrl} rel="noopener">Official source</a></p>
            </article>
          );
        })}
      </div>
      {results.length === 0 && <p>No tools match. Try a wider search.</p>}
    </div>
  );
}

export function SubscriptionCalculator({ tools }) {
  const sorted = useMemo(() => [...tools].sort((a, b) => a.name.localeCompare(b.name)), [tools]);
  const [rows, setRows] = useState([{ slug: "", seats: 1, plan: "paid" }, { slug: "", seats: 1, plan: "paid" }, { slug: "", seats: 1, plan: "paid" }]);
  const bySlug = useMemo(() => Object.fromEntries(tools.map((t) => [t.slug, t])), [tools]);
  const result = subscriptionCost(rows.map((r) => ({ tool: bySlug[r.slug], seats: r.seats, plan: r.plan })));
  const update = (i, patch) => { setRows(rows.map((r, idx) => (idx === i ? { ...r, ...patch } : r))); trackEvent(ANALYTICS_EVENTS.subscriptionCalc); };
  return (
    <div>
      {rows.map((r, i) => (
        <div className="stack-slot" key={i}>
          <select aria-label={`Tool ${i + 1}`} value={r.slug} onChange={(e) => update(i, { slug: e.target.value })}>
            <option value="">Choose a tool</option>
            {sorted.map((t) => <option key={t.slug} value={t.slug}>{t.name} ({t.paidLabel})</option>)}
          </select>
          <label>Seats <input type="number" min="1" max="1000" value={r.seats} onChange={(e) => update(i, { seats: e.target.value })} /></label>
          <select aria-label="Plan" value={r.plan} onChange={(e) => update(i, { plan: e.target.value })}>
            <option value="paid">Paid plan</option>
            <option value="free">Free plan</option>
          </select>
        </div>
      ))}
      <button className="btn secondary" type="button" onClick={() => setRows([...rows, { slug: "", seats: 1, plan: "paid" }])}>Add tool</button>
      <h2>Total</h2>
      <p><b>{money(result.monthlyTotal)} a month, {money(result.annualTotal)} a year.</b></p>
      <ul>
        {result.lines.map((l) => (
          <li key={l.slug}>{l.name}: {l.plan} plan, {l.seats} seat(s), {money(l.monthly)}/month ({money(l.annual)}/year). Paid price verified as {l.paidLabel}.{l.hasFree ? ` Free plan exists: ${l.freeShort}.` : " No free plan."}</li>
        ))}
      </ul>
      {result.freeSavingsMonthly > 0 && (
        <p>Potential saving: switching the paid tools above that have a free plan to free would save {money(result.freeSavingsMonthly)} a month ({money(result.freeSavingsAnnual)} a year), if the free limits fit your work.</p>
      )}
      <p className="meta">Annual total is 12 x monthly. Annual billing discounts are not verified per tool, so they are not assumed. Prices are the cheapest verified paid plan per tool. See also the <a href="/stack-builder/">$0 Stack Builder</a>.</p>
    </div>
  );
}

export function ApiCalculator() {
  const [input, setInput] = useState(2000);
  const [output, setOutput] = useState(500);
  const [requests, setRequests] = useState(10000);
  const rows = apiComparison(API_MODELS, {
    inputTokensPerRequest: Number(input) || 0,
    outputTokensPerRequest: Number(output) || 0,
    requestsPerMonth: Number(requests) || 0,
  });
  const change = (setter) => (e) => { setter(e.target.value); trackEvent(ANALYTICS_EVENTS.apiCalc); };
  return (
    <div>
      <div className="stack-slot">
        <label>Input tokens per request <input type="number" min="0" value={input} onChange={change(setInput)} /></label>
        <label>Output tokens per request <input type="number" min="0" value={output} onChange={change(setOutput)} /></label>
        <label>Requests per month <input type="number" min="0" value={requests} onChange={change(setRequests)} /></label>
      </div>
      <p className="meta">Calculation runs in your browser. No API calls are made. Standard tier text token prices per 1M tokens, checked 2026-12-12. Batch, cache, audio, image and tool-call pricing are not modelled.</p>
      <div className="grid">
        {rows.map((r) => (
          <article className="card" key={r.provider + r.model}>
            <h3>{r.provider} {r.model}</h3>
            {r.supported ? (
              <>
                <p className="facts"><b>{money(r.monthly)} a month</b>, {money(r.perRequest)} per request</p>
                <p className="facts">Input ${r.inputPer1M}/1M, output ${r.outputPer1M}/1M</p>
              </>
            ) : (
              <p className="facts"><b>Not calculated.</b> Pricing structure unsupported here.</p>
            )}
            <p className="meta">{r.note} Checked {r.checked}. <a href={r.source} rel="noopener">Official pricing</a></p>
          </article>
        ))}
      </div>
    </div>
  );
}

export function AlternativeFinder({ tools, categories }) {
  const [category, setCategory] = useState("all");
  const [budget, setBudget] = useState("any");
  const [noCard, setNoCard] = useState(false);
  const [commercial, setCommercial] = useState("any");
  const [useCase, setUseCase] = useState("");
  const results = useMemo(
    () => alternativeFinder(tools, { category, budget, noCard, commercial, useCase }).slice(0, 40),
    [tools, category, budget, noCard, commercial, useCase]
  );
  const touch = () => trackEvent(ANALYTICS_EVENTS.alternativeFinder);
  return (
    <div>
      <div className="search-row">
        <select aria-label="Category" value={category} onChange={(e) => { setCategory(e.target.value); touch(); }}>
          <option value="all">All categories</option>
          {categories.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <select aria-label="Budget" value={budget} onChange={(e) => { setBudget(e.target.value); touch(); }}>
          <option value="any">Any budget</option>
          <option value="free">Free plan only</option>
          <option value="10">Up to $10/month</option>
          <option value="20">Up to $20/month</option>
        </select>
        <select aria-label="Commercial use" value={commercial} onChange={(e) => { setCommercial(e.target.value); touch(); }}>
          <option value="any">Commercial: any</option>
          <option value="permitted">Commercial permitted on free</option>
          <option value="not-unknown">Commercial status known</option>
        </select>
        <input type="search" aria-label="Use case" placeholder="Use case keyword" value={useCase} onChange={(e) => { setUseCase(e.target.value); touch(); }} />
        <label><input type="checkbox" checked={noCard} onChange={(e) => { setNoCard(e.target.checked); touch(); }} /> No card required</label>
      </div>
      <div className="grid">
        {results.map(({ tool: t, reasons }) => (
          <article className="card" key={t.slug}>
            <h3><a href={`/${t.slug}-review/`}>{t.name}</a></h3>
            <p className="tagline">{t.bestFor}</p>
            <ul>{reasons.map((r) => <li key={r}>{r}</li>)}</ul>
            <p className="meta">Checked {t.lastChecked}. <a href={`/alternatives/${t.slug}/`}>Alternatives to {t.name}</a></p>
          </article>
        ))}
      </div>
      {results.length === 0 && <p>No tools match those filters. Unknown commercial status is excluded from the permitted filter on purpose.</p>}
    </div>
  );
}
