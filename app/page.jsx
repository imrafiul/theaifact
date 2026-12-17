import {
  tools,
  slimTools,
  slimTool,
  categories,
  allCategories,
  categoryPath,
  stats,
  getTool,
  lastChecked,
} from "../lib/data";
import {
  WHATS_NEW_SLUGS,
  COMPARE_PAIRS,
  AUDIENCES,
  JOBS,
  top5OfMonth,
  top5Score,
  monthLabel,
} from "../lib/derived";
import DirectoryBrowser from "../components/DirectoryBrowser";
import WhatsNew from "../components/WhatsNew";
import NewsletterBox from "../components/NewsletterBox";

export default function Home() {
  const whatsNew = WHATS_NEW_SLUGS.map(getTool).filter(Boolean).map(slimTool);
  const firstPairs = COMPARE_PAIRS.slice(0, 12);
  const latestMonth = tools
    .map((t) => (t.addedAt || "").slice(0, 7))
    .filter(Boolean)
    .sort()
    .pop();
  const top5 = top5OfMonth(tools, latestMonth);

  return (
    <>
      <section className="hero">
        <h1>AI Tools Facts Directory</h1>
        <p>
          Verified free limits, first paid prices, and commercial-use facts
          for {stats.total} AI tools. Every fact was checked{" "}
          {lastChecked} against the official pricing page, so you can see
          what is really free before you sign up.
        </p>
        <p>
          <strong>{stats.withFree} tools with a free plan.</strong>{" "}
          {stats.commercialBlocked} free plans ban commercial use.{" "}
          {stats.noFreeAtAll} tools have no free plan at all.
        </p>
        <div className="chips" aria-label="Jump to a section">
          <a href="#directory">Directory</a>
          <a href="#whats-new">What&apos;s new</a>
          <a href="#compare">Compare</a>
          <a href="#best-for">Best for you</a>
          <a href="#free-by-job">Free by job</a>
          <a href="/tool-finder/">Tool Finder</a>
          <a href="/stack-builder/">Stack Builder</a>
          <a href="/new-tools/">New by month</a>
          <a href="/top-5-new-tools/">Top 5 of the Month</a>
          <a href="/price-changes/">Price changes</a>
        </div>
      </section>

      <NewsletterBox source="homepage" />

      <DirectoryBrowser tools={slimTools} categories={categories} />

      <WhatsNew tools={whatsNew} />

      <section id="top-5">
        <h2>Top 5 of the Month: {monthLabel(latestMonth)}</h2>
        <p>
          Ranked by a published scoring rule: free plan, no card,
          commercial use on free, and a first paid plan of $10 or less. 9
          points max.
        </p>
        <ol>
          {top5.map((t) => (
            <li key={t.slug}>
              <a href={`/${t.slug}-review/`}>{t.name}</a> ({top5Score(t)}
              /9, first paid {t.paidLabel})
            </li>
          ))}
        </ol>
        <p>
          <a href="/top-5-new-tools/">See the Top 5 of the Month</a>
        </p>
      </section>

      <section id="compare">
        <h2>Compare AI tools</h2>
        <p>
          Side-by-side facts: free plan, first paid price, commercial use on
          free, and the catch. Pick any two or three tools on the compare
          page.
        </p>
        <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Comparison</th>
              <th>Free plans</th>
              <th>First paid prices</th>
            </tr>
          </thead>
          <tbody>
            {firstPairs.map(([a, b]) => {
              const ta = getTool(a);
              const tb = getTool(b);
              if (!ta || !tb) return null;
              return (
                <tr key={`${a}-vs-${b}`}>
                  <td>
                    <a href={`/compare/${a}-vs-${b}/`}>
                      {ta.name} vs {tb.name}
                    </a>
                  </td>
                  <td>
                    {ta.hasFree ? ta.name : "No free plan"} /{" "}
                    {tb.hasFree ? tb.name : "No free plan"}
                  </td>
                  <td>
                    {ta.paidLabel} / {tb.paidLabel}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        </div>
        <p>
          <a href="/compare/">Compare all tools</a>
        </p>
      </section>

      <section id="best-for">
        <h2>Best free AI tools for you</h2>
        <div className="chips">
          {AUDIENCES.map((aud) => (
            <a
              key={aud.slug}
              href={`/best-free-ai-tools-for-${aud.slug}/`}
            >
              {aud.label}
            </a>
          ))}
        </div>
      </section>

      <section id="free-by-job">
        <h2>Free AI tools by job</h2>
        <p>Real free plans only. Trials are named separately.</p>
        <div className="chips">
          {JOBS.map((job) => (
            <a key={job.slug} href={`/free-ai-tools/${job.slug}/`}>
              {job.label}
            </a>
          ))}
        </div>
      </section>

      <section id="categories">
        <h2>Browse AI tools by category</h2>
        <p>
          Every category page lists all of its tools, free and paid,
          with links to each review and its alternatives.
        </p>
        <div className="chips">
          {allCategories.map((category) => (
            <a key={category} href={categoryPath(category)}>
              {category}
            </a>
          ))}
        </div>
        <p>
          <a href="/category/">All AI tool categories</a>
        </p>
      </section>

      <section id="finders">
        <h2>Find your stack</h2>
        <p>
          <a href="/tool-finder/">Tool Finder Quiz</a>: answer 3 questions
          and get your best match plus two runners-up.{" "}
          <a href="/stack-builder/">$0 Stack Builder</a>: build a free stack
          for your goal and copy it as plain text.
        </p>
      </section>
    </>
  );
}
