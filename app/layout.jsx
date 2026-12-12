import { Analytics } from "@vercel/analytics/next";
import "./globals.css";
import { stats } from "../lib/data";
import BackToTop from "../components/BackToTop";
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

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <head>
        <script
          async
          src="https://www.googletagmanager.com/gtag/js?id=G-TSTM8FKTDH"
        />
        <script
          dangerouslySetInnerHTML={{
            __html: `window.dataLayer = window.dataLayer || [];
function gtag(){dataLayer.push(arguments);}
gtag('js', new Date());
gtag('config', 'G-TSTM8FKTDH');`,
          }}
        />
      </head>
      <body>
        <header className="site-header">
          <a className="brand" href="/">
            <img src="/mark-green.png" alt="" width="35" height="28" />
            The AI Fact
          </a>
          <nav className="site-nav" aria-label="Main navigation">
            <a href="/">Directory</a>
            <div className="nav-drop">
              <button type="button" aria-haspopup="true">
                Discover
              </button>
              <div className="nav-menu">
                <a href="/top-5-new-tools/">Top 5 of the Month</a>
                <a href="/new-tools/">New by month</a>
                <a href="/#best-for">Best for</a>
                <a href="/free-ai-tools/">Free by job</a>
              </div>
            </div>
            <div className="nav-drop">
              <button type="button" aria-haspopup="true">
                Decide
              </button>
              <div className="nav-menu">
                <a href="/compare/">Compare</a>
                <a href="/stack-builder/">Stack Builder</a>
                <a href="/tool-finder/">Tool Finder Quiz</a>
                <a href="/commercial-use-checker/">Commercial Use Checker</a>
                <a href="/subscription-cost-calculator/">Subscription Calculator</a>
                <a href="/api-cost-calculator/">API Cost Calculator</a>
                <a href="/alternative-finder/">Alternative Finder</a>
              </div>
            </div>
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
        <Analytics />
      </body>
    </html>
  );
}
