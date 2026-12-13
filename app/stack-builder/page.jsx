import { stackTools } from "../../lib/data";
import { siteUrl } from "../../lib/shared";
import { homeBreadcrumb } from "../../lib/breadcrumb";
import StackBuilderClient from "../../components/StackBuilderClient";

export const metadata = {
  title: "$0 Stack Builder: Build a Free AI Tool Stack",
  description:
    "Build a stack of AI tools for your goal. The total says $0 only when every tool has a free plan; paid tools are named with real prices.",
};

export default function StackBuilderPage() {
  return (<><script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(homeBreadcrumb(siteUrl, "Stack Builder", "/stack-builder/")) }} /><StackBuilderClient tools={stackTools} /></>);
}
