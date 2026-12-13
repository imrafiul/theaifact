import { tools, lastChecked, siteUrl } from "../lib/data";
import { homeBreadcrumb } from "../lib/breadcrumb";
import { AUDIENCES, rankForAudience } from "../lib/derived";
import { ToolCard } from "./ToolCard";

export function BestForGuide({ audienceSlug }) {
  const aud = AUDIENCES.find((a) => a.slug === audienceSlug);
  if (!aud) {
    return (
      <>
        <h1>Guide not found</h1>
        <p>
          <a href="/">Back to the directory</a>.
        </p>
      </>
    );
  }

  const picks = rankForAudience(tools, aud);
  const blocked = picks.filter((t) => t.commStatus === "no");

  const faqs = [
    {
      q: `Are these tools really free for ${aud.label.toLowerCase()}?`,
      a: `Every pick has a free plan verified ${lastChecked} against its official pricing page. Free limits are shown on each card.`,
    },
    {
      q: "Can I use these free plans for paid client work?",
      a: "Only the picks whose free plan allows commercial use. Check the warning section below and each tool's commercial-use line before you sell work made with a free plan.",
    },
    {
      q: "Which pick should I start with?",
      a: `Start with the first pick, ${picks[0] ? picks[0].name : "the top-ranked tool"}, then add the next tools as your work grows.`,
    },
    {
      q: "Do any of these tools need a card for the free plan?",
      a: "Cards are marked on each tool's review page. Most picks need no card for free.",
    },
    {
      q: "How often are these facts re-checked?",
      a: "The directory re-checks prices and free limits monthly, starting 1 Dec 2026. The price-change feed logs every verified change.",
    },
  ];

  return (
    <article>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(homeBreadcrumb(siteUrl, `Best for ${aud.label}`, `/best-free-ai-tools-for-${aud.slug}/`)) }} />
      <p className="breadcrumb">
        <a href="/">Home</a> / Best for {aud.label}
      </p>
      <h1>{aud.title}</h1>

      <div className="quick-answer">
        <h2>Quick answer</h2>
        <p>
          The best free AI tools for {aud.label.toLowerCase()} are{" "}
          {picks
            .slice(0, 3)
            .map((t) => t.name)
            .join(", ")}
          , ranked from verified facts: real free limits, first paid prices,
          and commercial use on free. All {picks.length} picks below have a
          free plan.
        </p>
      </div>

      {blocked.length > 0 && (
        <div className="warning">
          <h2>Warning: free plans that ban commercial use</h2>
          <p>
            These picks have a free plan, but the free plan bans commercial
            use. Do not use their free output for paid work:
          </p>
          <ul>
            {blocked.map((t) => (
              <li key={t.slug}>
                <a href={`/${t.slug}-review/`}>{t.name}</a>: {t.commLabel}
              </li>
            ))}
          </ul>
        </div>
      )}

      <h2>The picks</h2>
      <div className="grid">
        {picks.map((t) => (
          <ToolCard key={t.slug} tool={t} />
        ))}
      </div>

      <section className="faq">
        <h2>FAQs</h2>
        {faqs.map((f, i) => (
          <details key={i}>
            <summary>{f.q}</summary>
            <p>{f.a}</p>
          </details>
        ))}
      </section>
    </article>
  );
}
