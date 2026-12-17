// New AI tools by month. Groups tools by the month they were added to the
// directory (addedAt). The month is the added month, not the launch month.
// No em dash anywhere in this file.
import { tools, stats, lastChecked, trimMetaDescription } from "../../lib/data";
import { toolsByMonth } from "../../lib/derived";
import { ToolCard } from "../../components/ToolCard";

export const metadata = {
  title: "New AI Tools by Month: Newest Verified Additions",
  description: trimMetaDescription(`New AI tools added to The AI Fact directory by month. ${stats.total} tools, newest first. The month shown is the month the tool was added to the directory after verification.`),
};

const FAQS = [
  {
    q: "What does the month on this page mean?",
    a: "It is the month the tool was added to this directory, after its free limit, first paid price, and commercial-use facts were checked against its official pricing page. It is not the month the tool launched.",
  },
  {
    q: "How are new tools found?",
    a: "Each morning the directory checks Product Hunt AI, TAAFT, Futurepedia, Toolify, and Future Tools for newly launched tools. Each candidate is verified against its official pricing page before it is added.",
  },
  {
    q: "Why is a tool I know missing from its launch month?",
    a: "A tool appears in the month it was added here, which can be later than its launch month, because every fact is verified before the tool goes live in the directory.",
  },
  {
    q: "How often are new tools added?",
    a: "The directory adds verified tools daily, aiming for 50 new tools a day across every category, with the Best-for guides and comparisons growing alongside.",
  },
  {
    q: "Can I suggest a tool to add?",
    a: "Yes. Use the Submit a tool form and the tool will be checked against its official pricing page before it is added. Submissions stay pending until they are verified.",
  },
];

export default function NewTools() {
  const months = toolsByMonth(tools);
  return (
    <>
      <p className="breadcrumb">
        <a href="/">Home</a> / New by month
      </p>
      <h1>New AI tools by month</h1>
      <p>
        The newest tools in the directory, grouped by the month they were
        added. {stats.total} tools so far, facts checked {lastChecked}.
      </p>
      <p>
        <strong>What the month means:</strong> the month shown is the month
        the tool was added to this directory after its facts were verified
        against its official pricing page. It is not the month the tool
        launched.
      </p>

      <div className="chips" aria-label="Jump to a month">
        {months.map((g) => (
          <a key={g.month} href={`#${g.month}`}>
            {g.label} ({g.tools.length})
          </a>
        ))}
      </div>

      {months.map((g) => (
        <section key={g.month} id={g.month}>
          <h2>
            {g.label} ({g.tools.length} tools)
          </h2>
          <div className="grid">
            {g.tools.map((t) => (
              <ToolCard key={t.slug} tool={t} />
            ))}
          </div>
        </section>
      ))}

      <p>
        <a href="/top-5-new-tools/">See the Top 5 of the Month</a>
      </p>

      <section className="faq">
        <h2>FAQs</h2>
        {FAQS.map((f, i) => (
          <details key={i}>
            <summary>{f.q}</summary>
            <p>{f.a}</p>
          </details>
        ))}
      </section>
    </>
  );
}
