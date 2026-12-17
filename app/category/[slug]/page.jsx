// Category listing page. Lists every tool in the category, free and
// paid, each with a contextual link to its review and to its
// alternatives page, so no review or alternatives page depends only
// on the sitemap or the homepage directory for discovery.
// No em dash in this file.
import { breadcrumbJsonLd } from "../../../lib/breadcrumb";
import {
  tools,
  allCategories,
  categorySlug,
  categoryPath,
  siteUrl,
  lastChecked,
  trimMetaDescription,
} from "../../../lib/data";

function categoryForSlug(slug) {
  return allCategories.find((c) => categorySlug(c) === slug) || null;
}

export function generateStaticParams() {
  return allCategories.map((c) => ({ slug: categorySlug(c) }));
}

export function generateMetadata({ params }) {
  const category = categoryForSlug(params.slug);
  if (!category) return { title: "Category not found" };
  const count = tools.filter((t) => t.category === category).length;
  return {
    title: `${category} AI Tools: Free Plans, Prices and Commercial Use`,
    alternates: { canonical: `${siteUrl}${categoryPath(category)}` },
    description: trimMetaDescription(
      `All ${count} verified ${category} AI tools with free limits, first paid prices and commercial-use facts, checked ${lastChecked} against official pricing.`
    ),
  };
}

export default function CategoryPage({ params }) {
  const category = categoryForSlug(params.slug);
  if (!category) {
    return (
      <>
        <h1>Category not found</h1>
        <p>
          <a href="/category/">Browse all categories</a>
        </p>
      </>
    );
  }

  const inCategory = tools
    .filter((t) => t.category === category)
    .sort((a, b) => a.name.localeCompare(b.name));
  const withFree = inCategory.filter((t) => t.hasFree).length;

  return (
    <article>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(
            breadcrumbJsonLd([
              { name: "Home", item: `${siteUrl}/` },
              { name: "Categories", item: `${siteUrl}/category/` },
              {
                name: category,
                item: `${siteUrl}${categoryPath(category)}`,
              },
            ])
          ),
        }}
      />
      <p className="breadcrumb">
        <a href="/">Home</a> / <a href="/category/">Categories</a> /{" "}
        {category}
      </p>
      <h1>{category} AI tools</h1>
      <p>
        All {inCategory.length} verified {category} tools in the
        directory, {withFree} with a real free plan and{" "}
        {inCategory.length - withFree} with no free plan. Facts checked{" "}
        {lastChecked} against official pricing pages. Open a review for
        the full free limit, first paid price, commercial-use rule and
        the catch, or compare alternatives before you pay.
      </p>
      <ul>
        {inCategory.map((t) => (
          <li key={t.slug}>
            <a href={`/${t.slug}-review/`}>{t.name} review</a>: {t.tagline}{" "}
            Free: {t.freeShort}. First paid: {t.paidLabel}. Not sure it
            fits? Compare{" "}
            <a href={`/alternatives/${t.slug}/`}>
              alternatives to {t.name}
            </a>{" "}
            with their free limits and first paid prices.
          </li>
        ))}
      </ul>
      <h2>Other categories</h2>
      <div className="chips">
        {allCategories
          .filter((c) => c !== category)
          .map((c) => (
            <a key={c} href={categoryPath(c)}>
              {c}
            </a>
          ))}
      </div>
    </article>
  );
}
