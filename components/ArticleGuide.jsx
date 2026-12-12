import { siteUrl } from "../lib/data";
export function ArticleGuide({ article }) {
  const base = article.section === "best-for" ? "best-for" : "free-ai-tools-for";
  const url = `${siteUrl}/${base}/${article.slug}/`;
  const jsonLd = { "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: [
    { "@type": "ListItem", position: 1, name: "Home", item: `${siteUrl}/` },
    { "@type": "ListItem", position: 2, name: article.title, item: url } ] };
  return (<article>
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
    <p className="breadcrumb"><a href="/">Home</a> / {article.title}</p>
    <h1>{article.title}</h1>
    <p>Published {article.publishDate}. Facts checked against official pricing pages, dates per tool below.</p>
    <p>{article.intro}</p>
    <h2>Quick recommendations</h2>
    <ul>{article.quickPicks.map((q) => <li key={q.slug}><a href={`/${q.slug}-review/`}>{q.name}</a>: {q.why}</li>)}</ul>
    <h2>Comparison table</h2>
    <table><thead><tr><th>Tool</th><th>Free plan</th><th>Card required</th><th>Paid from</th><th>Commercial use on free</th></tr></thead>
    <tbody>{article.tools.map((t) => <tr key={t.slug}><td><a href={`/${t.slug}-review/`}>{t.name}</a></td><td>{t.freeShort}</td><td>{t.card}</td><td>{t.paidLabel}</td><td>{t.commLabel}</td></tr>)}</tbody></table>
    <h2>How we selected these tools</h2><p>{article.methodology}</p>
    {article.tools.map((t) => (<section key={t.slug}>
      <h2>{t.name}</h2><p>{t.useCase}</p>
      <p>Free: {t.freeShort}. Card required: {t.card}. Paid: {t.paidLabel}. Commercial use: {t.commLabel}</p>
      <p><strong>Should you pay?</strong> {t.shouldYouPay}</p>
      <p><a href={`/${t.slug}-review/`}>Full facts</a> · <a href={`/alternatives/${t.slug}/`}>Alternatives</a> · <a href={t.officialUrl} rel="noopener">Official pricing</a> (checked {t.lastChecked})</p>
    </section>))}
    <h2>Recommended free stack</h2>
    <p>{article.freeStack.length ? article.freeStack.join(", ") : "No confirmed no-card stack yet."} Build yours in the <a href="/stack-builder/">Stack Builder</a> and check permissions in the <a href="/commercial-use-checker/">Commercial Use Checker</a>.</p>
    <h2>FAQs</h2>
    {article.faqs.map((f) => <div key={f.q}><h3>{f.q}</h3><p>{f.a}</p></div>)}
    <h2>Sources</h2>
    <ul>{article.sources.map((s) => <li key={s.name}>{s.name}: <a href={s.url} rel="noopener">official pricing</a>, checked {s.checked}</li>)}</ul>
  </article>);
}
