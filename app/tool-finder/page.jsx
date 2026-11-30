import { tools } from "../../lib/data";
import QuizClient from "../../components/QuizClient";

export const metadata = {
  title: "Tool Finder Quiz: Find Your AI Tool in 3 Questions",
  description:
    "Answer 3 questions and get your best AI tool match plus two runners-up, from verified free plans, prices, and commercial-use facts.",
};

export default function ToolFinderPage() {
  return <QuizClient tools={tools} />;
}
