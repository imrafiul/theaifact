import { tools, getTool, readingMinutes, reviewUrl, siteUrl, categoryPath, trimMetaDescription } from "../../lib/data";
import { reviewJsonLd } from "../../lib/growth";
import { attractiveTitle, toolFaqs, quickAnswer } from "../../lib/derived";
import { LogoTile } from "../../components/ToolCard";
import ShareButtons from "../../components/ShareButtons";
import { reviewDecision } from "../../lib/product";

export function generateStaticParams() {
  return tools.map((t) => ({ reviewSlug: `${t.slug}-review` }));
}

export function generateMetadata({ params }) {
  const tool = getTool((params.reviewSlug || "").replace(/-review$/, ""));
  if (!tool) return { title: "Tool not found" };
  const title = `${tool.name} Review: ${attractiveTitle(tool)}`;
  return {
    title,
    description: trimMetaDescription(quickAnswer(tool)),
    alternates: { canonical: reviewUrl(tool) },
    openGraph: { title, description: trimMetaDescription(quickAnswer(tool)), url: reviewUrl(tool) },
  };
}

export default function ToolReview({ params }) {
  const tool = getTool((params.reviewSlug || "").replace(/-review$/, ""));
  if (!tool) {
    return (
      <>
        <h1>Tool not found</h1>
        <p>
          This tool is not in the directory yet. <a href="/">Back to the directory</a>.
        </p>
      </>
    );
  }

  const faqs = toolFaqs(tool);
  const minutes = readingMinutes(
    `${tool.tagline} ${tool.freeDetail || ""} ${tool.catchText} ${(tool.useCases || []).join(" ")}`
  );
  const title = attractiveTitle(tool);
  const updates = tool.updates || [];

  return (
    <article>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(reviewJsonLd(tool, siteUrl)) }} />
      <p className="breadcrumb">
        <a href="/">Home</a> / <a href="/#directory">Directory</a> /{" "}
        <a href={categoryPath(tool.category)}>{tool.category}</a> /{" "}
        {tool.name} Review
      </p>
      <div className="logo-row">
        <LogoTile tool={tool} />
        <div>
          <h1>
            {tool.name} Review
          </h1>
          <p className="muted">
            {title} | By {tool.vendor} | Facts checked {tool.lastChecked} |{" "}
            {minutes} min read
          </p>
        </div>
      </div>

      <div className="snippet">
        <strong>theaifact.com/{tool.slug}-review/</strong>
        <br />
        {tool.name} Review: {title} | The AI Fact
        <br />
        {quickAnswer(tool)}
      </div>

      <div className="quick-answer">
        <h2>Quick answer</h2>
        <p>{quickAnswer(tool)}</p>
      </div>

      <h2>{title}</h2>
      <p>{tool.tagline}</p>
      <p>
        <strong>Best for:</strong> {tool.bestFor}
      </p>


      {(() => { const d = reviewDecision(tool); return (
        <>
          <h2>Should you pay for {tool.name}?</h2>
          <ul>
            <li><strong>Who should use it:</strong> {d.whoShouldUse}</li>
            <li><strong>Who should avoid paying:</strong> {d.whoShouldAvoidPaying}</li>
            <li><strong>Free versus paid:</strong> {d.freeVsPaid}</li>
            <li><strong>Limits and hidden costs:</strong> {d.limitsAndCatch}</li>
            <li><strong>Card required for free:</strong> {d.cardRequired}</li>
            <li><strong>Commercial use on free:</strong> {d.commercialUse}</li>
          </ul>
          <p>
            Evidence: <a href={d.pricingUrl} rel="noopener noreferrer">official pricing page</a>,
            facts checked {d.lastChecked}. Compare{" "}
            <a href={d.alternativesPath}>{tool.name} alternatives</a> before paying.
          </p>
          <p>
            Check <a href="/commercial-use-checker/">commercial-use rights</a>, estimate
            your <a href="/subscription-cost-calculator/">subscription cost</a>, or find{" "}
            <a href="/alternative-finder/">alternatives by budget</a>.
          </p>
        </>
      ); })()}

      <h2>Free plan</h2>
      <p>
        <strong>Free:</strong> {tool.freeShort}
      </p>
      {tool.freeDetail && <p>{tool.freeDetail}</p>}
      {tool.cardRequired !== undefined && (
        <p>
          <strong>Card required for free:</strong>{" "}
          {tool.cardRequired === null ? "Not stated" : tool.cardRequired ? "Yes" : "No"}
        </p>
      )}
      {tool.freePros && tool.freePros.length > 0 && (
        <>
          <h3>Free plan pros</h3>
          <ul>
            {tool.freePros.map((p, i) => (
              <li key={i}>{p}</li>
            ))}
          </ul>
        </>
      )}
      {tool.freeCons && tool.freeCons.length > 0 && (
        <>
          <h3>Free plan cons</h3>
          <ul>
            {tool.freeCons.map((c, i) => (
              <li key={i}>{c}</li>
            ))}
          </ul>
        </>
      )}

      <h2>Paid plan</h2>
      <p>
        <strong>First paid:</strong> {tool.paidLabel}
      </p>
      {tool.paidPros && tool.paidPros.length > 0 && (
        <>
          <h3>Paid plan pros</h3>
          <ul>
            {tool.paidPros.map((p, i) => (
              <li key={i}>{p}</li>
            ))}
          </ul>
        </>
      )}
      {tool.paidCons && tool.paidCons.length > 0 && (
        <>
          <h3>Paid plan cons</h3>
          <ul>
            {tool.paidCons.map((c, i) => (
              <li key={i}>{c}</li>
            ))}
          </ul>
        </>
      )}

      <h2>Commercial use on free</h2>
      <p>{tool.commLabel}</p>
      {tool.commStatus === "no" && (
        <div className="warning">
          <strong>Warning:</strong> the free plan of {tool.name} bans
          commercial use. Do not use free output to sell or monetise work.
        </div>
      )}

      <h2>The catch</h2>
      <p>{tool.catchText}</p>

      {tool.useCases && tool.useCases.length > 0 && (
        <>
          <h2>What it is good for</h2>
          <ul>
            {tool.useCases.map((u, i) => (
              <li key={i}>{u}</li>
            ))}
          </ul>
        </>
      )}

      {tool.alternatives && tool.alternatives.length > 0 && (
        <>
          <h2>Alternatives</h2>
          <ul>
            {tool.alternatives.map((alt) => (
              <li key={alt.slug}>
                <a href={`/${alt.slug}-review/`}>{alt.name}</a> (
                {alt.category})
              </li>
            ))}
          </ul>
          <p>
            <a href={`/alternatives/${tool.slug}/`}>
              See all alternatives to {tool.name}
            </a>
          </p>
        </>
      )}

      <section className="faq">
        <h2>FAQs</h2>
        {faqs.map((f, i) => (
          <details key={i}>
            <summary>{f.q}</summary>
            <p>{f.a}</p>
          </details>
        ))}
      </section>

      {updates.length > 0 && (
        <>
          <h2>Fact-change history</h2>
          <ul>
            {updates.map((u, i) => (
              <li key={i}>
                {u.date ? `${u.date}: ` : ""}
                {u.change || u.text || JSON.stringify(u)}
              </li>
            ))}
          </ul>
        </>
      )}

      <p>
        <a href={tool.officialUrl} rel="noopener noreferrer">
          Check the official pricing page for {tool.name}
        </a>{" "}
        (opens the vendor site). Facts checked {tool.lastChecked}.
      </p>
      <ShareButtons
        url={reviewUrl(tool)}
        text={`${tool.name} Review: ${title} | The AI Fact`}
        label="Share this tool"
      />
      <p>
        <a href="/#directory">Back to the directory</a>
      </p>
    </article>
  );
}
