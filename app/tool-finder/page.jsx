import { quizTools } from "../../lib/data";
import { siteUrl } from "../../lib/shared";
import { homeBreadcrumb } from "../../lib/breadcrumb";
import QuizClient from "../../components/QuizClient";

export const metadata = {
  title: "Tool Finder Quiz: Find Your AI Tool in 3 Questions",
  description:
    "Answer 3 questions and get your best AI tool match plus two runners-up, from verified free plans, prices, and commercial-use facts.",
};

export default function ToolFinderPage() {
  return (<><script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(homeBreadcrumb(siteUrl, "Tool Finder Quiz", "/tool-finder/")) }} /><QuizClient tools={quizTools} /></>);
}
