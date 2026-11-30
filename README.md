# The AI Fact, AI Tools Facts Directory (theaifact.com)

Static Next.js site (App Router, `output: "export"`) rebuilt from the verified
catalog in the Muse web artifact `ai-tools-facts-directory-v2`.

## Develop

```bash
npm install
npm run dev
```

## Build

```bash
npm run build
```

Output goes to `out/` and can be deployed to Vercel, Netlify, Cloudflare Pages,
or any static host. No environment variables are required. No backend exists
yet: newsletter signups and tool submissions are stored in the browser
(localStorage) and marked as pending verification. Connect an email service at
deploy time where `lib/newsletter.js` says so.

## Data

`data/tools.json` holds the full verified catalog (250 tools, facts checked
2026-11-29). `data/meta.json` holds catalog stats, the price-change feed, and
the newsletter subscriber count snapshot. Never edit a price or free limit
without re-checking the tool's official pricing page.
