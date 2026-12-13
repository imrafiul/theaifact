import AudienceClient from "../../components/AudienceClient";
import { siteUrl, audienceTools, categories } from "../../lib/data";

export const metadata = {
  title: "Saved tools and watchlist | The AI Fact",
  description: "Your saved AI tools, comparisons, change alerts and recommendations, stored only in your browser.",
  alternates: { canonical: `${siteUrl}/saved/` },
  robots: { index: false, follow: false },
};

export default function SavedPage() {
  return (
    <section className="hero">
      <h1>Saved tools and watchlist</h1>
      <p>Account-free and private: everything on this page is stored only in your browser.</p>
      <AudienceClient tools={audienceTools} categories={categories} />
    </section>
  );
}
