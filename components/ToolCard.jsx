import { initials } from "../lib/shared";
import { categoryPath } from "../lib/meta";
import ShortlistButton from "./ShortlistButton";

// A card shows a "Watch out:" line only where a real catch applies: no free
// plan, a commercial ban on free, or a one-time credit pot that never refills.
const ONE_TIME_POT = /(one-time|spent once|one-off|single grant)/i;
const NEVER_REFILLS =
  /never (refill|renew|refresh)|does not renew|do not renew|doesn't renew|never renew/i;

function hasRealCatch(tool) {
  if (!tool.hasFree) return true;
  if (tool.commStatus === "no") return true;
  const c = tool.catchText || "";
  return ONE_TIME_POT.test(c) && NEVER_REFILLS.test(c);
}

// First sentence of the verified catch text, verbatim, so the card line stays short.
function firstSentence(text) {
  const s = (text || "").trim();
  if (!s) return "";
  const first = s.split(/\.\s+/)[0];
  return first.endsWith(".") ? first : `${first}.`;
}

export function LogoTile({ tool }) {
  if (tool.logoUrl) {
    return (
      <img
        src={tool.logoUrl}
        alt={`${tool.name} logo`}
        width={44}
        height={44}
        loading="lazy"
      />
    );
  }
  return (
    <span className="logo-tile" aria-hidden="true">
      {initials(tool.name)}
    </span>
  );
}

export function ToolCard({ tool }) {
  return (
    <article className="card">
      <div className="logo-row">
        <LogoTile tool={tool} />
        <div>
          <h3>
            <a href={`/${tool.slug}-review/`}>{tool.name}</a>
          </h3>
          <a className="badge" href={categoryPath(tool.category)}>{tool.category}</a>{" "}
          {tool.hasFree ? (
            <span className="badge free">Free plan</span>
          ) : (
            <span className="badge nofree">No free plan</span>
          )}{" "}
          {tool.commStatus === "no" && (
            <span className="badge blocked">Free bans commercial use</span>
          )}
        </div>
      </div>
      <p className="tagline">{tool.tagline}</p>
      <p className="facts">
        <b>Free:</b> {tool.freeShort}
      </p>
      <p className="facts">
        <b>First paid:</b> {tool.paidLabel}
      </p>
      <p className="facts">
        <b>Commercial use on free:</b> {tool.commLabel}
      </p>
      {hasRealCatch(tool) && tool.catchText && (
        <p className="facts watchout">
          <b>Watch out:</b> {firstSentence(tool.catchText)}
        </p>
      )}
      <p className="meta">Facts checked {tool.lastChecked}</p>
      <a className="btn" href={`/${tool.slug}-review/`}>
        Full facts
      </a>{" "}
      <ShortlistButton slug={tool.slug} name={tool.name} />
    </article>
  );
}
