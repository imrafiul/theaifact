// Category index. Every catalog category, including Productivity,
// has a listing page under /category/<slug>/ that links every review
// and alternatives page in that category. No em dash in this file.
import { homeBreadcrumb } from "../../lib/breadcrumb";
import {
  tools,
  allCategories,
  categoryPath,
  siteUrl,
  stats,
  trimMetaDescription,
} from "../../lib/data";

export const metadata = {
  title: "AI Tool Categories: Browse Verified Tools by Category",
  alternates: { canonical: `${siteUrl}/category/` },
  description: trimMetaDescription(
    `Browse ${stats.total} verified AI tools by category, with free limits, first paid prices and commercial-use facts checked ${stats.lastChecked}.`
  ),
};

export default function CategoryIndex() {
  return (
    <article>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(
            homeBreadcrumb(siteUrl, "AI Tool Categories", "/category/")
          ),
        }}
      />
      <p className="breadcrumb">
        <a href="/">Home</a> / Categories
      </p>
      <h1>AI tool categories</h1>
      <p>
        Every category in the directory, with every tool listed on its
        category page. Free limits, first paid prices and commercial-use
        facts are checked against official pricing pages, last checked{" "}
        {stats.lastChecked}.
      </p>
      <ul>
        {allCategories.map((category) => {
          const inCategory = tools.filter((t) => t.category === category);
          const withFree = inCategory.filter((t) => t.hasFree).length;
          return (
            <li key={category}>
              <a href={categoryPath(category)}>{category} AI tools</a> (
              {inCategory.length} tools, {withFree} with a free plan)
            </li>
          );
        })}
      </ul>
      <p>
        Looking only for tools with a real free plan? See{" "}
        <a href="/free-ai-tools/">free AI tools by job</a>.
      </p>
    </article>
  );
}
