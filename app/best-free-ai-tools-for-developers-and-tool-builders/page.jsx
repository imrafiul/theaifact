import { AUDIENCES } from "../../lib/derived";
import { trimMetaDescription } from "../../lib/data";
import { BestForGuide } from "../../components/BestForGuide";

export function generateMetadata() {
  const aud = AUDIENCES.find((a) => a.slug === "developers-and-tool-builders");
  if (!aud) return { title: "Guide not found" };
  return {
    title: `${aud.title} (Verified Free Plans)`,
    description: trimMetaDescription(`${aud.count} verified free AI tools for ${aud.label.toLowerCase()}, ranked from checked facts: free limits, first paid prices, and commercial use on free.`),
  };
}

export default function Page() {
  return <BestForGuide audienceSlug="developers-and-tool-builders" />;
}
