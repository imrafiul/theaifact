import { breadcrumbJsonLd } from "../../../lib/breadcrumb";
import { tools, getTool, siteUrl, categoryPath, trimMetaDescription } from "../../../lib/data";
import { ToolCard } from "../../../components/ToolCard";

export function generateStaticParams() {
  return tools.map((t) => ({ tool: t.slug }));
}

export function generateMetadata({ params }) {
  const tool = getTool(params.tool);
  if (!tool) return { title: "Alternatives not found" };
  return {
    title: `${tool.name} Alternatives: Free and Paid Options`,
    alternates: { canonical: `${siteUrl}/alternatives/${tool.slug}/` },
    description: trimMetaDescription(`Verified alternatives to ${tool.name} with free limits, first paid prices, and commercial-use facts.`),
  };
}

export default function Alternatives({ params }) {
  const tool = getTool(params.tool);
  if (!tool) {
    return (
      <>
        <h1>Tool not found</h1>
        <p>
          <a href="/">Back to the directory</a>.
        </p>
      </>
    );
  }

  const alts = (tool.alternatives || [])
    .map((a) => getTool(a.slug))
    .filter(Boolean);

  return (
    <article>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbJsonLd([{ name: "Home", item: `${siteUrl}/` }, { name: tool.category, item: `${siteUrl}${categoryPath(tool.category)}` }, { name: `${tool.name} Alternatives`, item: `${siteUrl}/alternatives/${tool.slug}/` }])) }} />
      <p className="breadcrumb">
        <a href="/">Home</a> / <a href={categoryPath(tool.category)}>{tool.category}</a> / Alternatives / {tool.name}
      </p>
      <h1>{tool.name} Alternatives</h1>
      <p>
        <a href={`/${tool.slug}-review/`}>{tool.name}</a>: {tool.tagline}{" "}
        Free: {tool.freeShort}. First paid: {tool.paidLabel}.
      </p>
      {alts.length === 0 && (
        <p>No alternatives were recorded for this tool yet.</p>
      )}
      <div className="grid">
        {alts.map((t) => (
          <ToolCard key={t.slug} tool={t} />
        ))}
      </div>
      <p>
        <a href="/#directory">Browse the full directory</a>
      </p>
    </article>
  );
}
