---
title: Estimating AI API Costs With Verified Pricing
published: false
tags: ai, api, webdev, tools
canonical_url: https://www.theaifact.com/api-cost-calculator/
---

API pricing pages are easy to misread. Input tokens, output tokens, cached input, batch discounts, long-context surcharges: the number you budget with is rarely the number on the headline. This post walks through a simple, honest way to estimate model costs, using the same verified data behind our [API Cost Calculator](https://www.theaifact.com/api-cost-calculator/?utm_source=dev&utm_medium=social&utm_campaign=offpage_week1).

## The basic formula

For most chat and completion APIs, cost per request is:

```
cost = (input_tokens / 1,000,000) * input_price
     + (output_tokens / 1,000,000) * output_price
```

Output tokens usually dominate. In the models we track, output is priced at roughly 4 to 6 times input. A support chatbot with short prompts and long answers costs far more per conversation than the input price suggests.

## Worked example with checked prices

These are Standard rates verified against official provider documentation in December 2026. Always recheck before budgeting, because promotional pricing expires.

| Model | Input per 1M | Output per 1M | Checked |
| --- | ---: | ---: | --- |
| OpenAI GPT-5.6 Luna | $0.20 | $1.20 | 2026-12-12 |
| OpenAI GPT-5.6 Terra | $2.00 | $12.00 | 2026-12-12 |
| OpenAI GPT-6.3 Astra | $8.00 | $40.00 | 2026-12-14 |
| Anthropic Claude Haiku 4.5 | $1.00 | $5.00 | 2026-12-12 |
| Anthropic Claude Sonnet 5 | $2.00 | $10.00 | 2026-12-12 |
| Anthropic Claude Opus 5 | $5.00 | $25.00 | 2026-12-12 |

Say your feature makes 10,000 requests a month, averaging 2,000 input tokens and 500 output tokens. That is 20M input and 5M output tokens monthly.

- GPT-5.6 Luna: 20 x $0.20 + 5 x $1.20 = $4 + $6 = **$10/month**
- Claude Sonnet 5: 20 x $2.00 + 5 x $10.00 = $40 + $50 = **$90/month**
- GPT-6.3 Astra: 20 x $8.00 + 5 x $40.00 = $160 + $200 = **$360/month**

Same feature, same traffic, a 36x cost difference driven purely by model choice. That spread is why model selection is a budget decision, not just a quality decision.

## The details that break estimates

**Cached input.** GPT-6.3 Astra lists cached input at $0.40 per 1M tokens, far below the $8 standard input rate. If your prompt has a large static system section, caching changes the maths completely. Our calculator notes cached pricing where providers publish it, but does not model it, and says so.

**Long-context surcharges.** Several OpenAI models price prompts over 272K input tokens higher. If you stuff documents into context, the standard rate is not your rate.

**Promotional pricing.** GPT-5.6 Sol carried promotional pricing noted on its official page until 30 November 2026. Budgeting on a promo rate without a recheck date is how a prototype becomes an invoice surprise.

**Batch and cache discounts** exist on the Anthropic side too, and are likewise noted rather than modelled in our data. The honest approach is to label what an estimate excludes.

## Estimate before you build

Our [API Cost Calculator](https://www.theaifact.com/api-cost-calculator/?utm_source=dev&utm_medium=social&utm_campaign=offpage_week1) lets you enter monthly requests and average token counts and compare models side by side, with the source link and checked date for every price. It is part of [The AI Fact](https://www.theaifact.com/?utm_source=dev&utm_medium=social&utm_campaign=offpage_week1), a 923-tool catalogue verified against official pricing pages, where unknown facts are recorded as "not stated" rather than guessed.

If you build with AI APIs, run your numbers before the architecture hardens around the most expensive model in the table.
