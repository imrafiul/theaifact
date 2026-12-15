// Phase 4 interactive tools: pure logic, no network, no personal data.
// Analytics: event names only, fired through window.gtag when present.

export const ANALYTICS_EVENTS = {
  commercialUseSearch: "commercial_use_checker_search",
  subscriptionCalc: "subscription_cost_calculator_use",
  apiCalc: "api_cost_calculator_use",
  alternativeFinder: "alternative_finder_use",
};

export function trackEvent(name) {
  if (typeof window !== "undefined" && typeof window.gtag === "function") {
    window.gtag("event", name);
  }
}

// --- Commercial use ---
// commStatus values in catalog: yes, yes-caveat, paid, no, na.
// Unknown (na or anything else) is never approval.
export function commercialVerdict(tool) {
  switch (tool.commStatus) {
    case "yes":
      return { level: "permitted", label: "Commercial use permitted on free plan" };
    case "yes-caveat":
      return { level: "restricted", label: "Permitted with restrictions, read the caveat" };
    case "paid":
      return { level: "restricted", label: "Commercial use only on a paid plan" };
    case "no":
      return { level: "not-permitted", label: "Commercial use not permitted on free plan" };
    default:
      return { level: "unknown", label: "Unknown, not verified. Do not assume permission" };
  }
}

export function commercialSearch(tools, { query = "", level = "all", category = "all" } = {}) {
  const q = query.trim().toLowerCase();
  return tools.filter((t) => {
    if (category !== "all" && t.category !== category) return false;
    if (level !== "all" && commercialVerdict(t).level !== level) return false;
    if (q && !(t.name + " " + t.category + " " + (t.tagline || "")).toLowerCase().includes(q)) return false;
    return true;
  });
}

// --- Subscription cost ---
// entries: [{tool, seats, plan: "free"|"paid", billing: "monthly"|"annual"}]
// paidNum is the verified monthly price of the cheapest paid plan.
// Annual billing is shown as 12 x monthly because annual discounts are
// not verified per tool in the catalog. That is stated in the UI.
export function subscriptionCost(entries) {
  const lines = entries.filter((e) => e.tool).map((e) => {
    const seats = Math.max(1, Number(e.seats) || 1);
    const monthly = e.plan === "paid" ? (e.tool.paidNum || 0) * seats : 0;
    return {
      name: e.tool.name,
      slug: e.tool.slug,
      seats,
      plan: e.plan,
      monthly,
      annual: monthly * 12,
      paidLabel: e.tool.paidLabel,
      hasFree: !!e.tool.hasFree,
      freeShort: e.tool.freeShort,
    };
  });
  const monthlyTotal = lines.reduce((s, l) => s + l.monthly, 0);
  const freeSavingsMonthly = lines
    .filter((l) => l.plan === "paid" && l.hasFree)
    .reduce((s, l) => s + l.monthly, 0);
  return {
    lines,
    monthlyTotal,
    annualTotal: monthlyTotal * 12,
    freeSavingsMonthly,
    freeSavingsAnnual: freeSavingsMonthly * 12,
    allFree: lines.length > 0 && monthlyTotal === 0,
  };
}

// --- API cost ---
// Prices per 1M tokens, standard tier, checked 2026-12-12 against
// official provider pages. Unsupported structures are marked, not guessed.
export const API_MODELS = [
  { provider: "OpenAI", model: "GPT-5.6 Luna", inputPer1M: 0.2, outputPer1M: 1.2, source: "https://developers.openai.com/api/docs/models/gpt-5.6-luna", checked: "2026-12-12", note: "Prompts over 272K input tokens priced higher, not modelled." },
  { provider: "OpenAI", model: "GPT-5.6 Terra", inputPer1M: 2, outputPer1M: 12, source: "https://developers.openai.com/api/docs/models/gpt-5.6-terra", checked: "2026-12-12", note: "Prompts over 272K input tokens priced higher, not modelled." },
  { provider: "OpenAI", model: "GPT-5.6 Sol", inputPer1M: 4, outputPer1M: 20, source: "https://developers.openai.com/api/docs/models/gpt-5.6-sol?ref=explainx", checked: "2026-12-12", note: "Official page noted promotional pricing until 30 Nov 2026, recheck before budgeting." },
  { provider: "OpenAI", model: "GPT-6.3 Astra", inputPer1M: 8, outputPer1M: 40, source: "https://developers.openai.com/api/docs/models/gpt-6.3-astra", checked: "2026-12-14", note: "Standard short context rate. Cached input $0.40 per 1M tokens, not modelled. Prompts over 272K input tokens priced higher, not modelled." },
  { provider: "Anthropic", model: "Claude Haiku 4.5", inputPer1M: 1, outputPer1M: 5, source: "https://docs.claude.com/docs/about-claude/models/", checked: "2026-12-12", note: "Batch and cache pricing not modelled." },
  { provider: "Anthropic", model: "Claude Sonnet 5", inputPer1M: 2, outputPer1M: 10, source: "https://docs.claude.com/docs/about-claude/models/", checked: "2026-12-12", note: "Batch and cache pricing not modelled." },
  { provider: "Anthropic", model: "Claude Opus 5", inputPer1M: 5, outputPer1M: 25, source: "https://docs.claude.com/docs/about-claude/models/", checked: "2026-12-12", note: "Batch and cache pricing not modelled." },
  { provider: "Google", model: "Gemini 2.5 Flash", inputPer1M: 0.3, outputPer1M: 2.5, source: "https://ai.google.dev/gemini-api/docs/pricing", checked: "2026-12-12", note: "Text input rate. Audio input priced higher, not modelled." },
  { provider: "Google", model: "Gemini 3.8 Flash", inputPer1M: 0.75, outputPer1M: 3.75, source: "https://ai.google.dev/gemini-api/docs/pricing", checked: "2026-12-12", note: "Rate scheduled to double on 1 Jan 2027 per official pricing page reports, recheck." },
  { provider: "Google", model: "Gemini 2.5 Pro", inputPer1M: null, outputPer1M: null, source: "https://ai.google.dev/gemini-api/docs/pricing", checked: "2026-12-12", note: "Unsupported here: tiered by prompt length, so no single rate is shown." },
];

export function apiCost(model, { inputTokensPerRequest = 0, outputTokensPerRequest = 0, requestsPerMonth = 0 } = {}) {
  if (model.inputPer1M == null || model.outputPer1M == null) {
    return { supported: false, monthly: null, perRequest: null };
  }
  const perRequest =
    (inputTokensPerRequest / 1e6) * model.inputPer1M +
    (outputTokensPerRequest / 1e6) * model.outputPer1M;
  return { supported: true, perRequest, monthly: perRequest * requestsPerMonth };
}

export function apiComparison(models, usage) {
  return models
    .map((m) => ({ ...m, ...apiCost(m, usage) }))
    .sort((a, b) => {
      if (!a.supported) return 1;
      if (!b.supported) return -1;
      return a.monthly - b.monthly;
    });
}

// --- Alternative finder ---
export function alternativeFinder(tools, { category = "all", budget = "any", freeOnly = false, noCard = false, commercial = "any", useCase = "" } = {}) {
  const uc = useCase.trim().toLowerCase();
  const results = [];
  for (const t of tools) {
    if (category !== "all" && t.category !== category) continue;
    if (freeOnly && !t.hasFree) continue;
    if (budget === "free" && !t.hasFree) continue;
    if (budget !== "any" && budget !== "free") {
      const cap = Number(budget);
      if (!t.hasFree && !(t.paidNum > 0 && t.paidNum <= cap)) continue;
    }
    if (noCard && t.cardRequired !== false) continue;
    const verdict = commercialVerdict(t);
    if (commercial === "permitted" && verdict.level !== "permitted") continue;
    if (commercial === "not-unknown" && verdict.level === "unknown") continue;
    const reasons = [];
    if (t.hasFree) reasons.push("Has a free plan: " + t.freeShort);
    if (t.cardRequired === false) reasons.push("No card required for free plan");
    if (verdict.level === "permitted") reasons.push("Commercial use permitted on free plan");
    if (verdict.level === "restricted") reasons.push(verdict.label);
    if (t.paidNum > 0) reasons.push("Paid from " + t.paidLabel);
    if (uc) {
      const hay = ((t.bestFor || "") + " " + (t.useCases || []).join(" ") + " " + (t.tagline || "")).toLowerCase();
      if (!hay.includes(uc)) continue;
      reasons.push("Matches use case: " + uc);
    }
    results.push({ tool: t, verdict, reasons });
  }
  // Relevance first: free + permitted + no card rank higher. No monetisation input.
  const score = (r) =>
    (r.tool.hasFree ? 2 : 0) +
    (r.verdict.level === "permitted" ? 2 : r.verdict.level === "restricted" ? 1 : 0) +
    (r.tool.cardRequired === false ? 1 : 0);
  return results.sort((a, b) => score(b) - score(a) || a.tool.name.localeCompare(b.tool.name));
}
