import { breadcrumbJsonLd } from "../../../lib/breadcrumb";
import { getTool, trimMetaDescription } from "../../../lib/data";
import {
  COMPARE_PAIRS,
  COMPARE_TRIPLES,
  compareVerdict,
  compareFaqs,
  pickLine,
} from "../../../lib/derived";
import ShareButtons from "../../../components/ShareButtons";

export function generateStaticParams() {
  const params = [];
  for (const pair of [...COMPARE_PAIRS, ...COMPARE_TRIPLES]) {
    params.push({ pair: pair.join("-vs-") });
  }
  return params;
}

export function generateMetadata({ params }) {
  const slugs = params.pair.split("-vs-");
  const list = slugs.map(getTool).filter(Boolean);
  if (!list.length) return { title: "Comparison not found" };
  const names = list.map((t) => t.name);
  const title = `${names.join(" vs ")}: Free Plans, Prices, and the Catch`;
  return {
    title,
    description: trimMetaDescription(compareVerdict(list)),
    alternates: {
      canonical: `https://www.theaifact.com/compare/${params.pair}/`,
    },
  };
}

export default function ComparePage({ params }) {
  const slugs = params.pair.split("-vs-");
  const list = slugs.map(getTool).filter(Boolean);
  if (list.length < 2) {
    return (
      <>
        <h1>Comparison not found</h1>
        <p>
          Pick two or three tools to compare.{" "}
          <a href="/compare/">Back to comparisons</a>.
        </p>
      </>
    );
  }

  const names = list.map((t) => t.name);
  const faqs = compareFaqs(list);

  return (
    <article>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbJsonLd([{ name: "Home", item: "https://www.theaifact.com/" }, { name: "Compare", item: "https://www.theaifact.com/compare/" }, { name: names.join(" vs "), item: `https://www.theaifact.com/compare/${params.pair}/` }])) }} />
      <p className="breadcrumb">
        <a href="/">Home</a> / <a href="/compare/">Compare</a> /{" "}
        {names.join(" vs ")}
      </p>
      <h1>
        {names.join(" vs ")}
      </h1>

      <div className="quick-answer">
        <h2>Quick verdict</h2>
        <p>{compareVerdict(list)}</p>
      </div>

      <ShareButtons
        url={`https://www.theaifact.com/compare/${params.pair}/`}
        text={`${names.join(" vs ")}: Free Plans, Prices, and the Catch | The AI Fact`}
        label="Share this comparison"
      />

      <h2>Fact table</h2>
      <table>
        <thead>
          <tr>
            <th>Fact</th>
            {list.map((t) => (
              <th key={t.slug}>{t.name}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>Free plan</td>
            {list.map((t) => (
              <td key={t.slug}>{t.freeShort}</td>
            ))}
          </tr>
          <tr>
            <td>First paid plan</td>
            {list.map((t) => (
              <td key={t.slug}>{t.paidLabel}</td>
            ))}
          </tr>
          <tr>
            <td>Commercial use on free</td>
            {list.map((t) => (
              <td key={t.slug}>{t.commLabel}</td>
            ))}
          </tr>
          <tr>
            <td>Best for</td>
            {list.map((t) => (
              <td key={t.slug}>{t.bestFor}</td>
            ))}
          </tr>
          <tr>
            <td>Category</td>
            {list.map((t) => (
              <td key={t.slug}>{t.category}</td>
            ))}
          </tr>
          <tr>
            <td>Facts checked</td>
            {list.map((t) => (
              <td key={t.slug}>{t.lastChecked}</td>
            ))}
          </tr>
        </tbody>
      </table>

      {list.map((t) => (
        <section key={t.slug}>
          <h2>{t.name}: pros, cons, and catch</h2>
          <p>
            <a href={`/${t.slug}-review/`}>Full facts</a>
          </p>
          {t.freePros && t.freePros.length > 0 && (
            <>
              <h3>Free pros</h3>
              <ul>
                {t.freePros.map((p, i) => (
                  <li key={i}>{p}</li>
                ))}
              </ul>
            </>
          )}
          {t.freeCons && t.freeCons.length > 0 && (
            <>
              <h3>Free cons</h3>
              <ul>
                {t.freeCons.map((c, i) => (
                  <li key={i}>{c}</li>
                ))}
              </ul>
            </>
          )}
          {t.paidPros && t.paidPros.length > 0 && (
            <>
              <h3>Paid pros</h3>
              <ul>
                {t.paidPros.map((p, i) => (
                  <li key={i}>{p}</li>
                ))}
              </ul>
            </>
          )}
          {t.paidCons && t.paidCons.length > 0 && (
            <>
              <h3>Paid cons</h3>
              <ul>
                {t.paidCons.map((c, i) => (
                  <li key={i}>{c}</li>
                ))}
              </ul>
            </>
          )}
          <h3>The catch</h3>
          <p>{t.catchText}</p>
        </section>
      ))}

      <h2>Pick one if</h2>
      <ul>
        {list.map((t) => (
          <li key={t.slug}>{pickLine(t)}</li>
        ))}
      </ul>

      <section className="faq">
        <h2>FAQs</h2>
        {faqs.map((f, i) => (
          <details key={i}>
            <summary>{f.q}</summary>
            <p>{f.a}</p>
          </details>
        ))}
      </section>

      <p>
        <a href="/compare/">Compare other tools</a>
      </p>
    </article>
  );
}
