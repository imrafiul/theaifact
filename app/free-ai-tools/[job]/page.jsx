import { breadcrumbJsonLd } from "../../../lib/breadcrumb";
import { tools, lastChecked, siteUrl, categoryPath, trimMetaDescription } from "../../../lib/data";
import { JOBS, jobTools } from "../../../lib/derived";
import { ToolCard } from "../../../components/ToolCard";

export function generateStaticParams() {
  return JOBS.map((j) => ({ job: j.slug }));
}

export function generateMetadata({ params }) {
  const job = JOBS.find((j) => j.slug === params.job);
  if (!job) return { title: "Page not found" };
  return {
    title: `${job.title} (Real Free Plans Only)`,
    alternates: { canonical: `${siteUrl}/free-ai-tools/${job.slug}/` },
    description: trimMetaDescription(`Free AI tools for ${job.label.toLowerCase()} with real free plans verified ${lastChecked}. Trials are named separately, never counted as free.`),
  };
}

export default function FreeByJob({ params }) {
  const job = JOBS.find((j) => j.slug === params.job);
  if (!job) {
    return (
      <>
        <h1>Page not found</h1>
        <p>
          <a href="/">Back to the directory</a>.
        </p>
      </>
    );
  }

  const freeTools = jobTools(tools, job);
  const trials = tools.filter(
    (t) =>
      job.categories.includes(t.category) &&
      !t.hasFree &&
      /trial/i.test(t.freeShort)
  );

  return (
    <article>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbJsonLd([{ name: "Home", item: `${siteUrl}/` }, { name: "Free AI Tools by Job", item: `${siteUrl}/free-ai-tools/` }, { name: job.label, item: `${siteUrl}/free-ai-tools/${job.slug}/` }])) }} />
      <p className="breadcrumb">
        <a href="/">Home</a> / Free by job / {job.label}
      </p>
      <h1>{job.title}</h1>
      <p>
        Every tool below has a real free plan, verified {lastChecked}{" "}
        against its official pricing page. Tools that only offer a trial
        are listed separately and are not counted as free.
      </p>

      <h2>Free tools ({freeTools.length})</h2>
      {freeTools.length === 0 && (
        <p>No tool in this job has a verified free plan yet.</p>
      )}
      <div className="grid">
        {freeTools.map((t) => (
          <ToolCard key={t.slug} tool={t} />
        ))}
      </div>

      {trials.length > 0 && (
        <>
          <h2>Trials only (not free plans)</h2>
          <p>
            These tools offer a trial, not a permanent free plan:
          </p>
          <ul>
            {trials.map((t) => (
              <li key={t.slug}>
                <a href={`/${t.slug}-review/`}>{t.name}</a>: {t.freeShort}
              </li>
            ))}
          </ul>
        </>
      )}

      <h2>All tools in this category</h2>
      <p>
        This page lists free plans only. For every tool in the
        category, including paid-only tools, see{" "}
        {job.categories.map((category, i) => (
          <span key={category}>
            {i > 0 ? " and " : ""}
            <a href={categoryPath(category)}>{category} AI tools</a>
          </span>
        ))}
        .
      </p>

      <h2>Other jobs</h2>
      <div className="chips">
        {JOBS.filter((j) => j.slug !== job.slug).map((j) => (
          <a key={j.slug} href={`/free-ai-tools/${j.slug}/`}>
            {j.label}
          </a>
        ))}
      </div>
    </article>
  );
}
