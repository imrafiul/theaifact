import { initials } from "../lib/data";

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
          <span className="badge">{tool.category}</span>{" "}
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
      <p className="meta">Facts checked {tool.lastChecked}</p>
      <a className="btn" href={`/${tool.slug}-review/`}>
        Full facts
      </a>
    </article>
  );
}
