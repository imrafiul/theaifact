import articles from "../../../data/articles.json";
import { siteUrl, trimMetaDescription } from "../../../lib/data";
import { ArticleGuide } from "../../../components/ArticleGuide";
const today = new Date().toISOString().slice(0, 10);
const list = articles.filter((a) => a.section === "free-by-job" && (a.published || a.publishDate <= today));
export function generateStaticParams() { return list.map((a) => ({ slug: a.slug })); }
export function generateMetadata({ params }) {
  const a = list.find((x) => x.slug === params.slug);
  if (!a) return { title: "Page not found" };
  return { title: a.title, description: trimMetaDescription(a.description), alternates: { canonical: `${siteUrl}/free-ai-tools-for/${a.slug}/` } };
}
export default function Page({ params }) {
  const a = list.find((x) => x.slug === params.slug);
  if (!a) return <h1>Page not found</h1>;
  return <ArticleGuide article={a} />;
}
