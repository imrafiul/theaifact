import { tools } from "../../lib/data";
import StackBuilderClient from "../../components/StackBuilderClient";

export const metadata = {
  title: "$0 Stack Builder: Build a Free AI Tool Stack",
  description:
    "Build a stack of AI tools for your goal. The total says $0 only when every tool has a free plan; paid tools are named with real prices.",
};

export default function StackBuilderPage() {
  return <StackBuilderClient tools={tools} />;
}
