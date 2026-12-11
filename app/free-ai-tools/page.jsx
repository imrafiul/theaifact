import { JOBS } from "../../lib/derived";
import { stats, siteUrl } from "../../lib/data";

export const metadata = {
  title: "Free AI Tools by Job",
  alternates: { canonical: `${siteUrl}/free-ai-tools/` },
  description: `Free AI tools by job, real free plans only, verified ${stats.lastChecked}. Trials are named separately.`,
};

export default function FreeByJobIndex() {
  return (
    <>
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
    </>
  );
}
