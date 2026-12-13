import { homeBreadcrumb } from "../../lib/breadcrumb";
import { siteUrl } from "../../lib/data";
import { ApiCalculator } from "../../components/InteractiveTools";

export const metadata = {
  title: "AI API Cost Calculator: Token Pricing Compared",
  description: "Estimate monthly API cost from input tokens, output tokens and request volume across OpenAI, Anthropic and Google models with official pricing sources.",
  alternates: { canonical: siteUrl + "/api-cost-calculator/" },
};

export default function Page() {
  return (
    <section className="hero">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(homeBreadcrumb(siteUrl, "AI API Cost Calculator", "/api-cost-calculator/")) }} />
      <h1>AI API Cost Calculator</h1>
      <p>Estimate monthly API cost from input tokens, output tokens and request volume across OpenAI, Anthropic and Google models with official pricing sources.</p>
      <ApiCalculator  />
      <p>More tools: <a href="/commercial-use-checker/">Commercial Use Checker</a>, <a href="/subscription-cost-calculator/">Subscription Cost Calculator</a>, <a href="/api-cost-calculator/">API Cost Calculator</a>, <a href="/alternative-finder/">Alternative Finder</a>, <a href="/stack-builder/">$0 Stack Builder</a>, <a href="/compare/">Compare</a>.</p>
    </section>
  );
}
