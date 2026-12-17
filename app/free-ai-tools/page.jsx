import { homeBreadcrumb } from "../../lib/breadcrumb";
import { JOBS } from "../../lib/derived";
import { stats, siteUrl, trimMetaDescription } from "../../lib/data";

export const metadata = {
  title: "Free AI Tools by Job",
  alternates: { canonical: `${siteUrl}/free-ai-tools/` },
  description: trimMetaDescription(`Free AI tools by job, real free plans only, verified ${stats.lastChecked}. Trials are named separately.`),
};

export default function FreeByJobIndex() {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(homeBreadcrumb(siteUrl, "Free AI Tools by Job", "/free-ai-tools/")) }} />
      <h1>Free AI Tools by Job</h1>
      <p>
        Pick a job to see tools with real free plans. Trials are named
        separately on each page, never counted as free.
      </p>
      <ul>
        {JOBS.map((job) => (
          <li key={job.slug}>
            <a href={`/free-ai-tools/${job.slug}/`}>{job.title}</a>
          </li>
        ))}
      </ul>
      <p>
        For every tool in a category, including paid-only tools and
        categories with no free-by-job page, browse{" "}
        <a href="/category/">AI tools by category</a>.
      </p>
    </>
  );
}
