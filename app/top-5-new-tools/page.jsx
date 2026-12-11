// Top 5 of the Month. Ranked by the published scoring rule, from verified
// facts only: real free plan 3, no card needed to start 2, commercial use
// on free up to 3, first paid plan $10 or less 1. Total 9. Ties go to the
// lowest first paid price. No em dash anywhere in this file.
import { tools, reviewUrl } from "../../lib/data";
import {
  top5OfMonth,
  top5Score,
  top5Why,
  monthLabel,
} from "../../lib/derived";
import ShareButtons from "../../components/ShareButtons";

export const metadata = {
  title: "Top 5 New AI Tools of the Month: November 2026",
  description:
    "The Top 5 AI tools of the month, ranked by a published scoring rule from verified facts: free plan, no card, commercial use on free, and a first paid plan of $10 or less.",
};

export default function Top5NewTools() {
  const latestMonth = tools
    .map((t) => (t.addedAt || "").slice(0, 7))
    .filter(Boolean)
    .sort()
    .pop();
  const label = monthLabel(latestMonth);
  const picks = top5OfMonth(tools, latestMonth);

  return (
    <>
      <p className="breadcrumb">
        <a href="/">Home</a> / Top 5 of the Month
      </p>
      <h1>Top 5 of the Month: {label}</h1>
      <p>
        The five best-scoring tools added in {label}, ranked by a published
        scoring rule from verified facts only.
      </p>

      <div className="quick-answer">
        <h2>How the Top 5 is scored (9 points max)</h2>
        <p>
          Real free plan: 3 points. No card needed to start: 2 points.
          Commercial use on free: up to 3 points. First paid plan $10 or
          less: 1 point. Ties go to the lowest first paid price. Every
          point comes from facts checked against the tool&apos;s official
          pricing page.
        </p>
      </div>

      <ShareButtons
        url="https://www.theaifact.com/top-5-new-tools/"
        text={`Top 5 AI tools of ${label} | The AI Fact`}
        label="Share this page"
      />

      {picks.map((t, i) => {
        const score = top5Score(t);
        const why = top5Why(t);
        return (
          <section key={t.slug}>
            <h2>
              <span className="top5-rank">{i + 1}.</span>{" "}
              <a href={`/${t.slug}-review/`}>{t.name}</a> ({score}/9)
            </h2>
            <p>
              <strong>Why it made the Top 5:</strong> Scores {score} of 9:{" "}
              {why.join(", ")}.
            </p>
            <p>
              <strong>The catch:</strong> {t.catchText}
            </p>
            <p>
              <a className="btn" href={`/${t.slug}-review/`}>
                Full facts
              </a>
            </p>
          </section>
        );
      })}

      <p>
        <a href="/new-tools/">See all new tools by month</a>
      </p>
      <p className="muted">
        Scores are computed from the verified catalog at{" "}
        <a href="/">theaifact.com</a>. Prices and free limits change, so
        verify on the official pricing page before you pay.
      </p>
    </>
  );
}
