// Derived site content. Every pick, pair, and ranking below is computed from the
// verified catalog data in data/tools.json. Nothing here invents a price, a free
// limit, or a fact. No em dash anywhere in this file.

// What's New lists the newest tools first: the 50 tools of batch 8
// (2 Dec 2026), then the 19 tools of the 2 Dec daily new-tool watch,
// then the 20 tools of the 1 Dec daily new-tool watch, then batch 7
// (30 Nov 2026 night), batch 6, batch 5, and the 28 tools from the
// 29 Nov batch and the 30 Nov daily new-tool watch (AdsGroom,
// ContentIn for Agents, mellow, Munito AI, Skillland).
// 267 slugs in total.
export const WHATS_NEW_SLUGS = [
  "narakeet",
  "ai-studios",
  "alitu",
  "videoleap",
  "topaz-video-ai",
  "piclumen",
  "dream-by-wombo",
  "slazzer",
  "vectorizer-ai",
  "limewire-ai-studio",
  "smodin",
  "linguix",
  "sapling",
  "writer",
  "ginger-software",
  "genspark",
  "felo",
  "zotero",
  "paperpile",
  "conveythis",
  "poeditor",
  "linguise",
  "askcodi",
  "apidog",
  "stackblitz",
  "snyk",
  "semgrep",
  "portkey",
  "qdrant",
  "langfuse",
  "weaviate",
  "hootsuite",
  "buzzsumo",
  "brand24",
  "socialpilot",
  "laxis",
  "sybill",
  "bubbles",
  "vomo-ai",
  "airtable",
  "wrike",
  "evernote",
  "miro",
  "workato",
  "tray-ai",
  "uipath",
  "nanonets",
  "slidesgpt",
  "aippt",
  "sendsteps",
  "hexby",
  "watari",
  "kcap",
  "besydr",
  "atlaso-memory-gateway",
  "orchestra-personal",
  "responsly-ai",
  "arcangel",
  "one",
  "obvious",
  "quickvoc",
  "adlab-ai",
  "dripraven",
  "recpix",
  "opencrawl",
  "excellent",
  "samva",
  "adject",
  "kogvio",
  "episode",
  "aeosome",
  "adctrl",
  "sigship",
  "heyarlo",
  "superserve",
  "rystic",
  "scholar-search",
  "t-scriptor",
  "carry",
  "revix",
  "krayon-ai",
  "make-lyric-video",
  "replypen",
  "reclaimd",
  "vfxsmith",
  "makemods",
  "writeninja",
  "bounce-sessions",
  "draftbit",
  "filmora",
  "loom",
  "voicemod",
  "topaz-photo-ai",
  "snappa",
  "coolors",
  "meshy-ai",
  "placeit",
  "quso-ai",
  "hedra",
  "wordhero",
  "writecream",
  "seo-writing-ai",
  "paragraphai",
  "junia-ai",
  "answerthis",
  "genei",
  "anara",
  "sourcely",
  "scholarai",
  "cline",
  "supermaven",
  "graphite",
  "codeant-ai",
  "sourcery",
  "modal",
  "baseten",
  "runpod",
  "clarifai",
  "eden-ai",
  "mailerlite",
  "convertkit",
  "spyfu",
  "mangools",
  "later",
  "notiv",
  "speak-ai",
  "recordmeeting",
  "meeting-ai",
  "wudpecker",
  "morgen",
  "skedpal",
  "timehero",
  "autohive",
  "axiom-ai",
  "genially",
  "ahaslides",
  "pairaphrase",
  "lara-translate",
  "inngest",
  "microsoft-copilot",
  "languagetool",
  "prowritingaid",
  "hix-ai",
  "replika",
  "askyourpdf",
  "petal",
  "scisummary",
  "inciteful",
  "open-knowledge-maps",
  "piktochart",
  "cutout-pro",
  "venngage",
  "flair-ai",
  "evoto-ai",
  "animaker",
  "clipchamp",
  "powtoon",
  "renderforest",
  "vidnoz-ai",
  "kiro",
  "zencoder",
  "greptile",
  "kilo-code",
  "amp",
  "pinecone",
  "mistral-ai-api",
  "perplexity-api",
  "novita-ai",
  "stability-ai-api",
  "metricool",
  "publer",
  "brevo",
  "mailchimp",
  "serpstat",
  "rev",
  "happy-scribe",
  "bluedot",
  "turboscribe",
  "ramble",
  "calendly",
  "monday-com",
  "any-do",
  "slidespeak",
  "mentimeter",
  "latenode",
  "pabbly-connect",
  "dify",
  "reverso",
  "systran",
  "weglot",
  "phrase",
  "matecat",
  "slidebean",
  "presentations-ai",
  "emaze",
  "zoho-show",
  "haiku-deck",
  "outranking",
  "dashword",
  "seo-ai",
  "growthbar",
  "copymatic",
  "neuraltext",
  "adcreative-ai",
  "keenious",
  "scinapse",
  "openread",
  "avidnote",
  "researchpal",
  "claap",
  "jamie",
  "transkriptor",
  "typingmind",
  "huggingchat",
  "maxai",
  "hotpot-ai",
  "lets-enhance",
  "seaart-ai",
  "picmonkey",
  "elai-io",
  "cleanvoice-ai",
  "wisecut",
  "captions",
  "superhuman",
  "routine",
  "trevor-ai",
  "ellie",
  "vimcal",
  "heptabase",
  "dust",
  "vectorshift",
  "augment-code",
  "devin",
  "claude-code",
  "bito-ai",
  "openai-api",
  "anthropic-api",
  "deepseek-api",
  "xai-api",
  "adsgroom",
  "contentin-for-agents",
  "mellow",
  "munito-ai",
  "skillland",
  "monica",
  "sider",
  "merlin",
  "brave-leo",
  "proton-lumo",
  "picsart",
  "kittl",
  "adobe-express",
  "befunky",
  "artbreeder",
  "cleanup-pictures",
  "pixelcut",
  "animoto",
  "submagic",
  "gling",
  "podcastle",
  "riverside",
  "adobe-podcast",
  "auphonic",
  "fellow",
  "sembly-ai",
  "supernormal",
  "circleback",
];

export const COMPARE_PAIRS = [
  ["chatgpt", "claude"],
  ["chatgpt", "gemini"],
  ["midjourney", "adobe-firefly"],
  ["cursor", "github-copilot"],
  ["canva", "microsoft-designer"],
  ["otter-ai", "fireflies-ai"],
  ["gamma", "pitch"],
  ["zapier", "make"],
  ["descript", "capcut"],
  ["elevenlabs", "murf-ai"],
  ["semrush", "ahrefs"],
  ["perplexity", "you-com"],
  ["wisecut", "captions"],
];

export const COMPARE_TRIPLES = [
  ["chatgpt", "claude", "gemini"],
  ["cursor", "windsurf", "github-copilot"],
  ["midjourney", "leonardo", "adobe-firefly"],
  ["otter-ai", "fireflies-ai", "tldv"],
  ["canva", "adobe-express", "microsoft-designer"],
  ["elevenlabs", "murf-ai", "speechify"],
  ["weglot", "phrase", "matecat"],
  ["slidebean", "presentations-ai", "emaze"],
  ["outranking", "dashword", "seo-ai"],
  ["keenious", "scinapse", "openread"],
  ["claap", "jamie", "transkriptor"],
  ["typingmind", "huggingchat", "maxai"],
  ["augment-code", "devin", "claude-code"],
  ["openai-api", "anthropic-api", "deepseek-api"],
  ["trevor-ai", "routine", "vimcal"],
  ["animaker", "powtoon", "renderforest"],
  ["askyourpdf", "petal", "scisummary"],
  ["rev", "happy-scribe", "turboscribe"],
  ["metricool", "publer", "buffer"],
];

export const JOBS = [
  {
    slug: "writing",
    label: "Writing",
    title: "Free AI Tools for Writing",
    categories: ["Chat & Writing"],
    keywords: [],
    exclude: [],
  },
  {
    slug: "image-generation",
    label: "Image generation",
    title: "Free AI Tools for Image Generation",
    categories: ["Image & Design"],
    keywords: [],
    exclude: [],
  },
  {
    slug: "video-editing",
    label: "Video editing",
    title: "Free AI Tools for Video Editing",
    categories: ["Video & Audio"],
    keywords: ["video"],
    exclude: ["voice", "audio", "music", "speech", "podcast"],
  },
  {
    slug: "voice-and-audio",
    label: "Voice and audio",
    title: "Free AI Tools for Voice and Audio",
    categories: ["Video & Audio"],
    keywords: ["voice", "audio", "music", "speech", "podcast", "sound"],
    exclude: [],
  },
  {
    slug: "coding",
    label: "Coding",
    title: "Free AI Tools for Coding",
    categories: ["Developer Tools", "Developer APIs"],
    keywords: [],
    exclude: [],
  },
  {
    slug: "research",
    label: "Research",
    title: "Free AI Tools for Research",
    categories: ["Research"],
    keywords: [],
    exclude: [],
  },
  {
    slug: "meetings",
    label: "Meetings and notes",
    title: "Free AI Tools for Meetings and Notes",
    categories: ["Meetings & Transcription"],
    keywords: [],
    exclude: [],
  },
  {
    slug: "presentations",
    label: "Presentations",
    title: "Free AI Tools for Presentations",
    categories: ["Presentations"],
    keywords: [],
    exclude: [],
  },
  {
    slug: "translation",
    label: "Translation",
    title: "Free AI Tools for Translation",
    categories: ["Translation"],
    keywords: [],
    exclude: [],
  },
  {
    slug: "marketing",
    label: "Marketing and SEO",
    title: "Free AI Tools for Marketing and SEO",
    categories: ["Marketing & SEO"],
    keywords: [],
    exclude: [],
  },
  {
    slug: "automation",
    label: "Automation",
    title: "Free AI Tools for Automation",
    categories: ["Automation & Agents"],
    keywords: [],
    exclude: [],
  },
];

export const AUDIENCES = [
  {
    slug: "bloggers",
    label: "Bloggers",
    title: "Best Free AI Tools for Bloggers",
    count: 9,
    categories: ["Chat & Writing", "Marketing & SEO", "Image & Design"],
    keywords: ["blog", "writing", "seo", "content"],
  },
  {
    slug: "students",
    label: "Students",
    title: "Best Free AI Tools for Students",
    count: 9,
    categories: ["Research", "Chat & Writing", "Presentations"],
    keywords: ["study", "research", "paper", "notes", "learn"],
  },
  {
    slug: "video-creators",
    label: "Video Creators",
    title: "Best Free AI Tools for Video Creators",
    count: 8,
    categories: ["Video & Audio"],
    keywords: ["video", "audio", "voice", "edit"],
  },
  {
    slug: "developers-and-tool-builders",
    label: "Developers and Tool Builders",
    title: "Best Free AI Tools for Developers and Tool Builders",
    count: 8,
    categories: ["Developer Tools", "Developer APIs"],
    keywords: ["code", "api", "develop"],
  },
  {
    slug: "marketers-and-small-teams",
    label: "Marketers and Small Teams",
    title: "Best Free AI Tools for Marketers and Small Teams",
    count: 8,
    categories: ["Marketing & SEO", "Automation & Agents", "Image & Design"],
    keywords: ["marketing", "seo", "social", "ads"],
  },
];

export const READY_STACKS = [
  {
    id: "blogger",
    name: "Blogger stack",
    goal: "Write, illustrate, and promote blog posts",
    slots: [
      { role: "Writing", slug: "chatgpt" },
      { role: "Editing", slug: "grammarly" },
      { role: "Images", slug: "canva" },
      { role: "SEO", slug: "ubersuggest" },
      { role: "Scheduling", slug: "buffer" },
    ],
  },
  {
    id: "student",
    name: "Student stack",
    goal: "Research, write, and present coursework",
    slots: [
      { role: "Research", slug: "consensus" },
      { role: "Notes", slug: "notebooklm" },
      { role: "Writing", slug: "quillbot" },
      { role: "Slides", slug: "gamma" },
      { role: "Meeting notes", slug: "otter-ai" },
    ],
  },
  {
    id: "video-creator",
    name: "Video creator stack",
    goal: "Edit, voice, and clip short videos",
    slots: [
      { role: "Editing", slug: "capcut" },
      { role: "Scripting", slug: "descript" },
      { role: "Voiceover", slug: "elevenlabs" },
      { role: "Clips", slug: "opus-clip" },
      { role: "Thumbnails", slug: "canva" },
    ],
  },
];

// Ranking score from verified facts only. Free plan first, commercial use on
// free second, lower first paid price third.
export function scoreTool(tool) {
  let score = 0;
  if (tool.hasFree) score += 10;
  if (tool.commStatus === "yes") score += 5;
  else if (tool.commStatus === "yes-caveat") score += 3;
  else if (tool.commStatus === "na") score += 2;
  else if (tool.commStatus === "paid") score += 1;
  if (tool.paidNum && tool.paidNum > 0) score += Math.max(0, 5 - tool.paidNum / 10);
  return score;
}

// Top 5 of the Month scoring, as published on the Top 5 page. Real free
// plan 3, no card needed to start 2, commercial use on free up to 3
// (yes 3, yes-caveat 2), first paid plan $10 or less 1. Total 9.
// Ties break on the lowest first paid price, then name.
export function top5Score(tool) {
  let score = 0;
  if (tool.hasFree) score += 3;
  if (tool.cardRequired === false) score += 2;
  if (tool.commStatus === "yes") score += 3;
  else if (tool.commStatus === "yes-caveat") score += 2;
  if (tool.paidNum && tool.paidNum > 0 && tool.paidNum <= 10) score += 1;
  return score;
}

export function top5OfMonth(tools, month) {
  const inMonth = month
    ? tools.filter((t) => (t.addedAt || "").slice(0, 7) === month)
    : tools;
  const priced = (t) => (t.paidNum && t.paidNum > 0 ? t.paidNum : Infinity);
  return [...inMonth]
    .sort(
      (a, b) =>
        top5Score(b) - top5Score(a) ||
        priced(a) - priced(b) ||
        a.name.localeCompare(b.name)
    )
    .slice(0, 5);
}

// Why a tool scored what it did, from its verified facts only.
export function top5Why(tool) {
  const parts = [];
  if (tool.hasFree) parts.push(`free plan (${tool.freeShort})`);
  if (tool.cardRequired === false) parts.push("no card needed to start");
  if (tool.commStatus === "yes")
    parts.push("commercial use allowed on free");
  else if (tool.commStatus === "yes-caveat")
    parts.push("commercial use allowed on free with a caveat");
  if (tool.paidNum && tool.paidNum > 0 && tool.paidNum <= 10)
    parts.push(`first paid plan ${tool.paidLabel}`);
  return parts;
}

export function monthLabel(yyyymm) {
  const [y, m] = yyyymm.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

// Groups tools by the month they were added to the directory (addedAt),
// newest month first. The month is the added month, not the launch month.
export function toolsByMonth(tools) {
  const groups = {};
  for (const t of tools) {
    const key = (t.addedAt || t.lastChecked || "").slice(0, 7);
    if (!key) continue;
    (groups[key] = groups[key] || []).push(t);
  }
  return Object.keys(groups)
    .sort()
    .reverse()
    .map((key) => ({ month: key, label: monthLabel(key), tools: groups[key] }));
}

function matchesAudience(tool, audience) {
  if (!audience.categories.includes(tool.category)) return false;
  if (!audience.keywords.length) return true;
  const hay = `${tool.name} ${tool.tagline} ${tool.bestFor}`.toLowerCase();
  return audience.keywords.some((k) => hay.includes(k));
}

export function rankForAudience(tools, audience) {
  return tools
    .filter((t) => matchesAudience(t, audience))
    .sort((a, b) => scoreTool(b) - scoreTool(a) || a.name.localeCompare(b.name))
    .slice(0, audience.count);
}

export function jobTools(tools, job) {
  return tools.filter((t) => {
    if (!t.hasFree) return false;
    if (!job.categories.includes(t.category)) return false;
    const hay = `${t.name} ${t.tagline} ${t.bestFor}`.toLowerCase();
    if (job.keywords.length && !job.keywords.some((k) => hay.includes(k)))
      return false;
    if (job.exclude.length && job.exclude.some((k) => hay.includes(k)))
      return false;
    return true;
  });
}

export function attractiveTitle(tool) {
  // Fact-led suffix (Phase 1): free limit, first paid price and the
  // commercial catch from the verified record, so titles differ by
  // substance. Kept in lib/indexing.js to avoid a circular import here
  // is not needed: the logic is small and duplicated nowhere else.
  const shorten = (text, max) => {
    const t = String(text || "").replace(/\s+/g, " ").trim();
    if (t.length <= max) return t;
    const cut = t.slice(0, max);
    const at = cut.lastIndexOf(" ");
    return (at > 20 ? cut.slice(0, at) : cut).replace(/[,;:]$/, "");
  };
  const paid = shorten(tool.paidLabel, 44);
  if (!tool.hasFree) return `No Free Plan, First Paid: ${paid}`;
  if (tool.commStatus === "no")
    return `Free Plan Bans Commercial Use, Paid: ${paid}`;
  const free = shorten(tool.freeShort, 46);
  if (!tool.paidNum || tool.paidNum === 0) return `Free: ${free}`;
  return `Free: ${free}, Paid: ${paid}`;
}

export function toolFaqs(tool) {
  // Phase 1: only questions whose answers add synthesis beyond the
  // sections above. Restated free, paid, commercial and catch facts
  // were removed; they live in their own sections.
  const faqs = [];
  faqs.push({
    q: `When is ${tool.name} worth paying for?`,
    a: tool.hasFree
      ? `Pay when your real workload regularly passes the free limit (${tool.freeShort}). Until then the free plan costs $0. First paid plan: ${tool.paidLabel}.`
      : `${tool.name} has no free plan, so paying is the only way in. First paid plan: ${tool.paidLabel}. Check the catch section before paying.`,
  });
  const alts = tool.alternatives || [];
  faqs.push({
    q: `What are the best alternatives to ${tool.name}?`,
    a:
      alts.length > 0
        ? `Recorded alternatives in this directory: ${alts.map((a) => a.name).join(", ")}. The alternatives page compares free limits, first paid prices, card requirement and commercial use side by side.`
        : `No alternatives were recorded for this tool yet. The alternatives page lists same-category options with verified free and paid facts.`,
  });
  faqs.push({
    q: `How current are these ${tool.name} facts?`,
    a: `Free limits, first paid price and commercial-use facts were checked against the official pricing page on ${tool.lastChecked}. Prices change, so confirm on the official page before paying.`,
  });
  return faqs;
}

export function quickAnswer(tool) {
  if (!tool.hasFree) {
    return `${tool.name} has no free plan. First paid plan: ${tool.paidLabel}. ${tool.tagline}`;
  }
  return `${tool.name} is free with ${tool.freeShort}. First paid plan: ${tool.paidLabel}. Commercial use on free: ${tool.commLabel}`;
}

export function compareVerdict(list) {
  const freeOnes = list.filter((t) => t.hasFree).map((t) => t.name);
  const cheapest = [...list]
    .filter((t) => t.paidNum && t.paidNum > 0)
    .sort((a, b) => a.paidNum - b.paidNum)[0];
  const commercialOk = list
    .filter((t) => t.commStatus === "yes" || t.commStatus === "yes-caveat")
    .map((t) => t.name);
  const parts = [];
  if (freeOnes.length === list.length) {
    parts.push(`All ${list.length} tools have a free plan.`);
  } else if (freeOnes.length > 0) {
    parts.push(`${freeOnes.join(" and ")} have a free plan; the rest do not.`);
  } else {
    parts.push("None of these tools has a free plan.");
  }
  if (cheapest) {
    parts.push(
      `${cheapest.name} has the lowest first paid price at ${cheapest.paidLabel}.`
    );
  }
  if (commercialOk.length > 0) {
    parts.push(
      `${commercialOk.join(" and ")} allow commercial use on free.`
    );
  }
  return parts.join(" ");
}

export function compareFaqs(list) {
  const names = list.map((t) => t.name).join(", ");
  const freeOnes = list.filter((t) => t.hasFree);
  const faqs = [
    {
      q: `Which of ${names} has a free plan?`,
      a:
        freeOnes.length > 0
          ? `${freeOnes.map((t) => `${t.name} (${t.freeShort})`).join("; ")}.`
          : "None of them has a free plan.",
    },
    {
      q: `Which is cheapest to start paying for?`,
      a: (() => {
        const priced = [...list]
          .filter((t) => t.paidNum && t.paidNum > 0)
          .sort((a, b) => a.paidNum - b.paidNum);
        if (!priced.length)
          return "No first paid price is published for these tools, so compare them on their official pricing pages.";
        return `${priced[0].name} starts at ${priced[0].paidLabel}.`;
      })(),
    },
    {
      q: `Which allows commercial use on the free plan?`,
      a: (() => {
        const ok = list.filter(
          (t) => t.commStatus === "yes" || t.commStatus === "yes-caveat"
        );
        if (!ok.length)
          return "None of these tools clearly allows commercial use on free. Check each tool's official pricing page.";
        return ok.map((t) => `${t.name}: ${t.commLabel}`).join(" ");
      })(),
    },
    {
      q: `What is the biggest catch in this comparison?`,
      a: list.map((t) => `${t.name}: ${t.catchText}`).join(" "),
    },
    {
      q: `Where can I check the current prices?`,
      a: `On each tool's official pricing page: ${list
        .map((t) => `${t.name} (${t.officialUrl})`)
        .join(", ")}. Facts here were checked ${list[0].lastChecked}.`,
    },
  ];
  return faqs;
}

export function pickLine(tool) {
  return `Pick ${tool.name} if you want ${tool.bestFor.charAt(0).toLowerCase() + tool.bestFor.slice(1)}.`;
}
