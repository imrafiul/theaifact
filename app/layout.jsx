import "./globals.css";
import { stats, newsletterSubscribers } from "../lib/data";

export const metadata = {
  title: "The AI Fact: AI Tools Facts Directory",
  description:
    "Verified free limits, first paid prices, and commercial-use facts for 250 AI tools. Checked 2026-11-29 against official pricing pages.",
  metadataBase: new URL("https://theaifact.com"),
};

const NAV = [
  { href: "/", label: "Directory" },
  { href: "/free-ai-tools/", label: "Free by job" },
  { href: "/compare/", label: "Compare" },
  { href: "/tool-finder/", label: "Tool Finder" },
  { href: "/stack-builder/", label: "Stack Builder" },
  { href: "/price-changes/", label: "Price changes" },
  { href: "/submit-a-tool/", label: "Submit a tool" },
];

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>
        <header className="site-header">
          <a className="brand" href="/">
            The AI Fact
          </a>
          <nav className="site-nav">
            {NAV.map((item) => (
              <a key={item.href} href={item.href}>
                {item.label}
              </a>
            ))}
          </nav>
        </header>
        <main>{children}</main>
        <footer className="site-footer">
          <p>
            The AI Fact: verified free limits, pricing, and commercial-use
            facts for AI tools. Facts checked {stats.lastChecked} against
            official pricing pages.
          </p>
          <p>
            Newsletter subscribers: {newsletterSubscribers}. No emails
            are sent yet. Sign up for the weekly free-tools digest and we will
            start sending once an email service is connected.
          </p>
          <p>
            Prices and free limits change. Always verify on the official
            pricing page before you pay.
          </p>
        </footer>
      </body>
    </html>
  );
}
