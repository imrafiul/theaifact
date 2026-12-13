import { homeBreadcrumb } from "../../lib/breadcrumb";
import { commercialTools, categories, siteUrl } from "../../lib/data";
import { CommercialUseChecker } from "../../components/InteractiveTools";

export const metadata = {
  title: "AI Commercial Use Checker: Can You Sell Work Made With It?",
  description: "Check verified commercial-use permissions for 673 AI tools. Permitted, restricted and unknown are shown separately, with official sources and checked dates.",
  alternates: { canonical: siteUrl + "/commercial-use-checker/" },
};

export default function Page() {
  return (
    <section className="hero">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(homeBreadcrumb(siteUrl, "AI Commercial Use Checker", "/commercial-use-checker/")) }} />
      <h1>AI Commercial Use Checker</h1>
      <p>Check verified commercial-use permissions for 673 AI tools. Permitted, restricted and unknown are shown separately, with official sources and checked dates.</p>
      <CommercialUseChecker tools={commercialTools} categories={categories} />
      <p>More tools: <a href="/commercial-use-checker/">Commercial Use Checker</a>, <a href="/subscription-cost-calculator/">Subscription Cost Calculator</a>, <a href="/api-cost-calculator/">API Cost Calculator</a>, <a href="/alternative-finder/">Alternative Finder</a>, <a href="/stack-builder/">$0 Stack Builder</a>, <a href="/compare/">Compare</a>.</p>
    </section>
  );
}
