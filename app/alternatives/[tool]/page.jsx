import { breadcrumbJsonLd } from "../../../lib/breadcrumb";
import { tools, getTool, siteUrl, categoryPath, trimMetaDescription } from "../../../lib/data";
import { ToolCard } from "../../../components/ToolCard";
import {
  alternativesFor,
  pickReason,
  switchStay,
  cardLabel,
  commercialShort,
  comparePathFor,
} from "../../../lib/indexing";

export function generateStaticParams() {
  return tools.map((t) => ({ tool: t.slug }));
}

export function generateMetadata({ params }) {
  const tool = getTool(params.tool);
  if (!tool) return { title: "Alternatives not found" };
  const alts = alternativesFor(tool, tools);
  const names = alts.map((a) => a.tool.name).join(", ");
  return {
    title: `${tool.name} Alternatives: ${names}`,
    alternates: { canonical: `${siteUrl}/alternatives/${tool.slug}/` },
    description: trimMetaDescription(
      `Verified alternatives to ${tool.name}: ${names}. Free limits, first paid prices, card requirement and commercial-use facts compared. ${tool.name} free: ${tool.freeShort}. First paid: ${tool.paidLabel}.`
    ),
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

  const alts = alternativesFor(tool, tools);
  const { switchIf, stayIf } = switchStay(tool, alts);
  const comparePath = comparePathFor(tool);
  const rows = [{ tool, source: "self" }, ...alts];

  return (
    <article>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbJsonLd([{ name: "Home", item: `${siteUrl}/` }, { name: tool.category, item: `${siteUrl}${categoryPath(tool.category)}` }, { name: `${tool.name} Alternatives`, item: `${siteUrl}/alternatives/${tool.slug}/` }])) }} />
      <p className="breadcrumb">
        <a href="/">Home</a> / <a href={categoryPath(tool.category)}>{tool.category}</a> / Alternatives / {tool.name}
      </p>
      <h1>{tool.name} Alternatives</h1>
      <p>
        <a href={`/${tool.slug}-review/`}>{tool.name}</a>: {tool.tagline}{" "}
        Free: {tool.freeShort}. First paid: {tool.paidLabel}. Below are{" "}
        {alts.length} verified alternatives in {tool.category}, compared on
        free plan, first paid price, card requirement and commercial use on
        free. Unknown facts stay marked Not stated.
      </p>

      <h2>{tool.name} versus its alternatives</h2>
      <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Tool</th>
            <th>Free plan</th>
            <th>First paid</th>
            <th>Card for free</th>
            <th>Commercial use on free</th>
            <th>Facts checked</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ tool: t }) => (
            <tr key={t.slug}>
              <td>
                <a href={`/${t.slug}-review/`}>{t.name}</a>
                {t.slug === tool.slug ? " (this tool)" : ""}
              </td>
              <td>{t.hasFree ? t.freeShort : "No free plan"}</td>
              <td>{t.paidLabel}</td>
              <td>{cardLabel(t)}</td>
              <td>{commercialShort(t)}</td>
              <td>{t.lastChecked}</td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>

      <h2>Switch if</h2>
      <ul>
        {switchIf.map((line, i) => (
          <li key={i}>{line}</li>
        ))}
      </ul>
      <h2>Stay with {tool.name} if</h2>
      <ul>
        {stayIf.map((line, i) => (
          <li key={i}>{line}</li>
        ))}
      </ul>

      <h2>Why each alternative is listed</h2>
      <ul>
        {alts.map(({ tool: t, source }) => (
          <li key={t.slug}>
            <a href={`/${t.slug}-review/`}>{t.name}</a>:{" "}
            {pickReason(tool, t, source)}{" "}
            <a href={`/alternatives/${t.slug}/`}>Alternatives to {t.name}</a>
          </li>
        ))}
      </ul>

      <div className="grid">
        {alts.map(({ tool: t }) => (
          <ToolCard key={t.slug} tool={t} />
        ))}
      </div>
      <p>
        {comparePath && (
          <>
            See the head-to-head <a href={comparePath}>comparison including {tool.name}</a>.{" "}
          </>
        )}
        Browse the full <a href={categoryPath(tool.category)}>{tool.category} list</a>{" "}
        or <a href="/#directory">the full directory</a>.
      </p>
    </article>
  );
}
