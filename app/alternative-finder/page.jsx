import { homeBreadcrumb } from "../../lib/breadcrumb";
import { finderTools, categories, siteUrl } from "../../lib/data";
import { AlternativeFinder } from "../../components/InteractiveTools";

export const metadata = {
  title: "AI Alternative Finder: Filter by Budget, Free Plan and Commercial Use",
  description: "Find AI tool alternatives by budget, free access, card requirements, use case and commercial-use permission, with a stated reason for each result.",
  alternates: { canonical: siteUrl + "/alternative-finder/" },
};

export default function Page() {
  return (
    <section className="hero">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(homeBreadcrumb(siteUrl, "AI Alternative Finder", "/alternative-finder/")) }} />
      <h1>AI Alternative Finder</h1>
      <p>Find AI tool alternatives by budget, free access, card requirements, use case and commercial-use permission, with a stated reason for each result.</p>
      <AlternativeFinder tools={finderTools} categories={categories} />
      <p>More tools: <a href="/commercial-use-checker/">Commercial Use Checker</a>, <a href="/subscription-cost-calculator/">Subscription Cost Calculator</a>, <a href="/api-cost-calculator/">API Cost Calculator</a>, <a href="/alternative-finder/">Alternative Finder</a>, <a href="/stack-builder/">$0 Stack Builder</a>, <a href="/compare/">Compare</a>.</p>
    </section>
  );
}
