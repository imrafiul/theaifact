import { Analytics } from "@vercel/analytics/next";
import "./globals.css";
import { stats } from "../lib/data";
import BackToTop from "../components/BackToTop";
import NavDropdown from "../components/NavDropdown";
import NewsletterBox from "../components/NewsletterBox";
import ShareButtons from "../components/ShareButtons";

export const metadata = {
  title: "The AI Fact: AI Tools Facts Directory",
  description:
    "Verified free limits, first paid prices, and commercial-use facts for 494 AI tools. Checked 2026-12-02 against official pricing pages.",
  metadataBase: new URL("https://www.theaifact.com"),
  icons: { icon: "/mark-green-square.png" },
  verification: {
    google: "-Qj3QkYBdzMr2J_jz7IEao2jTj7nu75v-TNEJzkSSd0",
  },
};

// Analytics isolation (Analytics Testing Protocol v1.0, Mode A):
// GA4 and Vercel Analytics are ON by default in production so genuine
// visitors stay measurable. They are off in local dev and in Vercel
// preview/development builds so QA traffic does not contaminate
// production analytics. Override explicitly when needed:
// NEXT_PUBLIC_ANALYTICS_ENABLED=0 forces off (local QA builds),
// NEXT_PUBLIC_ANALYTICS_ENABLED=1 forces on.
const analyticsSetting = process.env.NEXT_PUBLIC_ANALYTICS_ENABLED;
const analyticsEnabled =
  analyticsSetting === "1" || analyticsSetting === "true"
    ? true
    : analyticsSetting === "0" || analyticsSetting === "false"
      ? false
      : process.env.VERCEL_ENV
        ? process.env.VERCEL_ENV === "production"
        : process.env.NODE_ENV === "production";

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <head>
        {analyticsEnabled && (
          <>
            <script
              async
              src="https://www.googletagmanager.com/gtag/js?id=G-TSTM8FKTDH"
            />
            <script
              dangerouslySetInnerHTML={{
                // On email token pages (/confirm/, /unsubscribe/) the URL
                // query carries a secret token. Send a sanitized
                // page_location without the query string so the token
                // never reaches GA4. All other pages keep the default
                // page_location, so campaign parameters still work.
                __html: `window.dataLayer = window.dataLayer || [];
function gtag(){dataLayer.push(arguments);}
gtag('js', new Date());
var tokenPage = /^\\/(confirm|unsubscribe)\\/?$/.test(window.location.pathname);
gtag('config', 'G-TSTM8FKTDH', tokenPage ? { page_location: window.location.origin + window.location.pathname } : {});`,
              }}
            />
          </>
        )}
      </head>
      <body>
        <header className="site-header">
          <a className="brand" href="/">
            <img src="/mark-green.png" alt="" width="35" height="28" />
            The AI Fact
          </a>
          <nav className="site-nav" aria-label="Main navigation">
            <a href="/">Directory</a>
            <NavDropdown
              label="Discover"
              items={[
                { href: "/top-5-new-tools/", label: "Top 5 of the Month" },
                { href: "/new-tools/", label: "New by month" },
                { href: "/#best-for", label: "Best for" },
                { href: "/free-ai-tools/", label: "Free by job" },
              ]}
            />
            <NavDropdown
              label="Decide"
              items={[
                { href: "/compare/", label: "Compare" },
                { href: "/stack-builder/", label: "Stack Builder" },
                { href: "/tool-finder/", label: "Tool Finder Quiz" },
                {
                  href: "/commercial-use-checker/",
                  label: "Commercial Use Checker",
                },
                {
                  href: "/subscription-cost-calculator/",
                  label: "Subscription Calculator",
                },
                { href: "/api-cost-calculator/", label: "API Cost Calculator" },
                { href: "/alternative-finder/", label: "Alternative Finder" },
              ]}
            />
            <a href="/price-changes/">Price changes</a>
            <a href="/saved/">Saved</a>
            <a className="nav-submit" href="/submit-a-tool/">
              Submit a tool
            </a>
          </nav>
        </header>
        <main>{children}</main>
        <footer className="site-footer">
          <div className="footer-grid">
            <div className="footer-col">
              <a className="brand" href="/">
                <img src="/mark-green.png" alt="" width="35" height="28" />
                The AI Fact
              </a>
              <p>
                Verified free limits, first paid prices, and commercial-use
                facts for {stats.total} AI tools.
              </p>
            </div>
            <div className="footer-col">
              <h3>Explore</h3>
              <ul>
                <li>
                  <a href="/">Directory</a>
                </li>
                <li>
                  <a href="/new-tools/">New by month</a>
                </li>
                <li>
                  <a href="/top-5-new-tools/">Top 5 of the Month</a>
                </li>
                <li>
                  <a href="/#best-for">Best for</a>
                </li>
                <li>
                  <a href="/free-ai-tools/">Free by job</a>
                </li>
                <li>
                  <a href="/category/">Categories</a>
                </li>
              </ul>
            </div>
            <div className="footer-col">
              <h3>Decide</h3>
              <ul>
                <li>
                  <a href="/compare/">Compare</a>
                </li>
                <li>
                  <a href="/stack-builder/">Stack Builder</a>
                </li>
                <li>
                  <a href="/tool-finder/">Tool Finder Quiz</a>
                </li>
                <li>
                  <a href="/price-changes/">Price changes</a>
                </li>
                <li>
                  <a href="/submit-a-tool/">Submit a tool</a>
                </li>
              </ul>
            </div>
            <div className="footer-col">
              <h3>How we check</h3>
              <p>
                Every fact is checked against the tool&apos;s official
                pricing page. Facts are re-checked monthly, starting 1 Dec
                2026.
              </p>
              <p>
                Prices and free limits change. Always verify on the official
                pricing page before you pay. Facts checked{" "}
                {stats.lastChecked}.
              </p>
            </div>
          </div>
          <ShareButtons
            url="https://www.theaifact.com/"
            text="The AI Fact: verified free limits, first paid prices, and commercial-use facts for 494 AI tools."
            label="Share this directory"
          />
          <NewsletterBox source="footer" />
          <div className="footer-bottom">
            <p>
              &copy; 2026 The AI Fact &middot; theaifact.com
            </p>
          </div>
        </footer>
        <BackToTop />
        {analyticsEnabled && <Analytics />}
      </body>
    </html>
  );
}
