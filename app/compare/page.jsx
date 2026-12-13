import { pickerTools, getTool, stats } from "../../lib/data";
import { COMPARE_PAIRS, COMPARE_TRIPLES } from "../../lib/derived";
import ComparePicker from "../../components/ComparePicker";
import ShareButtons from "../../components/ShareButtons";

export const metadata = {
  title: "Compare AI Tools: Free Plans, Prices, and Commercial Use",
  description:
    "Side-by-side AI tool comparisons from verified facts: free plan, first paid price, commercial use on free, and the catch.",
};

export default function CompareIndex() {
  return (
    <>
      <h1>Compare AI Tools</h1>
      <p>
        Every comparison uses verified facts checked {stats.lastChecked}{" "}
        against official pricing pages.
      </p>

      <ShareButtons
        url="https://www.theaifact.com/compare/"
        text="Compare AI Tools: Free Plans, Prices, and Commercial Use | The AI Fact"
        label="Share this page"
      />

      <ComparePicker tools={pickerTools} />

      <h2>Popular comparisons</h2>
      <ul>
        {COMPARE_PAIRS.map(([a, b]) => {
          const ta = getTool(a);
          const tb = getTool(b);
          return (
            <li key={`${a}-vs-${b}`}>
              <a href={`/compare/${a}-vs-${b}/`}>
                {ta.name} vs {tb.name}
              </a>
            </li>
          );
        })}
      </ul>

      <h2>3-way comparisons</h2>
      <ul>
        {COMPARE_TRIPLES.map(([a, b, c]) => {
          const ta = getTool(a);
          const tb = getTool(b);
          const tc = getTool(c);
          return (
            <li key={`${a}-vs-${b}-vs-${c}`}>
              <a href={`/compare/${a}-vs-${b}-vs-${c}/`}>
                {ta.name} vs {tb.name} vs {tc.name}
              </a>
            </li>
          );
        })}
      </ul>
    </>
  );
}
