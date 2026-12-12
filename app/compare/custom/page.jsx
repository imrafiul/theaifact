import { tools } from "../../../lib/data";
import CompareCustomClient from "../../../components/CompareCustomClient";

export const metadata = {
  title: "Custom AI Tool Comparison | The AI Fact",
  robots: { index: false, follow: false },
};

export default function CustomComparePage() {
  const slim = tools.map((t) => ({
    slug: t.slug, name: t.name, freeShort: t.freeShort, paidLabel: t.paidLabel,
    commLabel: t.commLabel, cardLabel: t.cardRequired === null ? "Not stated" : t.cardRequired ? "Yes" : "No", bestFor: t.bestFor,
    catchText: t.catchText, category: t.category, lastChecked: t.lastChecked,
  }));
  return <CompareCustomClient tools={slim} />;
}
