import { homeBreadcrumb } from "../../lib/breadcrumb";
import { subscriptionTools, siteUrl } from "../../lib/data";
import { SubscriptionCalculator } from "../../components/InteractiveTools";

export const metadata = {
  title: "AI Subscription Cost Calculator",
  description: "Calculate monthly and annual cost of your AI subscriptions by tool and seats, compare verified free and paid plans, and see transparent potential savings.",
  alternates: { canonical: siteUrl + "/subscription-cost-calculator/" },
};

export default function Page() {
  return (
    <section className="hero">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(homeBreadcrumb(siteUrl, "AI Subscription Cost Calculator", "/subscription-cost-calculator/")) }} />
      <h1>AI Subscription Cost Calculator</h1>
      <p>Calculate monthly and annual cost of your AI subscriptions by tool and seats, compare verified free and paid plans, and see transparent potential savings.</p>
      <SubscriptionCalculator tools={subscriptionTools} />
      <p>More tools: <a href="/commercial-use-checker/">Commercial Use Checker</a>, <a href="/subscription-cost-calculator/">Subscription Cost Calculator</a>, <a href="/api-cost-calculator/">API Cost Calculator</a>, <a href="/alternative-finder/">Alternative Finder</a>, <a href="/stack-builder/">$0 Stack Builder</a>, <a href="/compare/">Compare</a>.</p>
    </section>
  );
}
