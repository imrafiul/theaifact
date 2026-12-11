"use client";

import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import metadataCandidates from "../docs/metadata-fallback-queue.json";
import {
  COMM_STATUSES,
  TOOL_CATEGORIES,
  addTool,
  approveSubmission,
  canSaveSettings,
  checkAdminAccess,
  checkSubmission,
  commStatusLabel,
  csvEscape,
  deleteTool,
  filterSubscribers,
  filterTools,
  loadDashboardStats,
  loadLatestChanges,
  loadNewestTools,
  loadSettings,
  markSubmissionPublished,
  rejectSubmission,
  saveToolFacts,
} from "../lib/admin-utils";
import { REVIEW_STATUSES, TRANSITIONS, statusCounts, filterQueue, displayStatus, transitionSubmission, buildFactSheet, validateFactSheet } from "../lib/submission-review";

const FACT_FIELDS = [
  { key: "free_detail", label: "Free detail", type: "textarea" },
  { key: "free_short", label: "Free (short)", type: "text" },
  { key: "paid_label", label: "First paid plan", type: "text" },
  { key: "paid_num", label: "First paid price (number)", type: "number" },
  { key: "comm_status", label: "Commercial use on free", type: "select" },
  { key: "comm_label", label: "Commercial label", type: "text" },
  { key: "card_required", label: "Card required for free", type: "tristate" },
  { key: "catch_text", label: "Catch", type: "textarea" },
  { key: "best_for", label: "Best for", type: "text" },
  { key: "website", label: "Website", type: "url" },
  { key: "logo_url", label: "Logo URL", type: "url" },
];

const SECTIONS = [
  "Dashboard",
  "Tools",
  "Add Tool",
  "Submissions",
  "Newsletter",
  "Price Changes",
  "Metadata",
  "Site Settings",
];

function today() {
  return new Date().toISOString().slice(0, 10);
}

// csvEscape lives in lib/admin-utils.js: it quotes cells that need it
// and prefixes formula-like values (=, +, -, @, tab, carriage return)
// with a single quote so a spreadsheet does not execute them.

export default function AdminDashboard() {
  const [user, setUser] = useState(null);
  const [checking, setChecking] = useState(true);
  const [sessionErr, setSessionErr] = useState("");
  const [sessionNonce, setSessionNonce] = useState(0);
  // admin: "unknown" (not checked yet) | "yes" | "no".
  // The check calls the is_admin database function via RPC (see
  // checkAdminAccess): only an exact true result means admin. RLS
  // stays the real boundary; this frontend check only decides what
  // the browser shows, it grants nothing. Never trust editable user
  // metadata. Deny access by default.
  const [admin, setAdmin] = useState("unknown");
  const [deniedMsg, setDeniedMsg] = useState("");
  const [authzErr, setAuthzErr] = useState("");
  const [probeNonce, setProbeNonce] = useState(0);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loginMsg, setLoginMsg] = useState("");
  const [section, setSection] = useState("Dashboard");
  const [prefill, setPrefill] = useState(null);
  const [msg, setMsg] = useState("");

  useEffect(() => {
    let cancelled = false;
    setChecking(true);
    setSessionErr("");
    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (cancelled) return;
        setUser(data.session?.user ?? null);
        setChecking(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setSessionErr(
          "Could not check the session: " +
            ((err && err.message) || "network error") +
            ". Check your connection and try again."
        );
        setChecking(false);
      });
    const { data: sub } = supabase.auth.onAuthStateChange(
      (_event, session) => {
        if (cancelled) return;
        setUser(session?.user ?? null);
        if (!session) {
          setAdmin("unknown");
          setDeniedMsg("");
          setAuthzErr("");
        }
      }
    );
    return () => {
      cancelled = true;
      sub.subscription.unsubscribe();
    };
  }, [sessionNonce]);

  useEffect(() => {
    if (!user || admin !== "unknown") return;
    let cancelled = false;
    checkAdminAccess(supabase).then((res) => {
      if (cancelled) return;
      if (res.status === "admin") setAdmin("yes");
      else if (res.status === "denied") {
        setDeniedMsg(res.message || "");
        setAdmin("no");
      } else setAuthzErr(res.message);
    });
    return () => {
      cancelled = true;
    };
  }, [user, admin, probeNonce]);

  async function login(e) {
    e.preventDefault();
    setLoginMsg("");
    try {
      const { error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (error) setLoginMsg("Sign in failed: " + error.message);
    } catch (err) {
      setLoginMsg(
        "Sign in failed: network error. Check your connection and try again."
      );
    }
  }

  async function logout() {
    try {
      await supabase.auth.signOut();
    } catch {
      // The session listener clears state anyway.
    }
    setUser(null);
    setAdmin("unknown");
    setDeniedMsg("");
    setAuthzErr("");
    setSection("Dashboard");
  }

  if (checking) return <p>Checking session...</p>;

  if (sessionErr) {
    return (
      <div className="admin-login">
        <h1>Admin login</h1>
        <p role="status">{sessionErr}</p>
        <button
          className="btn"
          type="button"
          onClick={() => setSessionNonce((n) => n + 1)}
        >
          Try again
        </button>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="admin-login">
        <h1>Admin login</h1>
        <p>Sign in with the admin account to manage the directory.</p>
        <form onSubmit={login}>
          <div className="form-field">
            <label htmlFor="admin-email">Email</label>
            <input
              id="admin-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </div>
          <div className="form-field">
            <label htmlFor="admin-password">Password</label>
            <input
              id="admin-password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </div>
          <button className="btn" type="submit">
            Sign in
          </button>
        </form>
        {loginMsg && <p role="status">{loginMsg}</p>}
        <p className="muted">
          No sign-up here. The admin account is created in the Supabase
          dashboard (Authentication).
        </p>
      </div>
    );
  }

  if (admin === "unknown" && !authzErr) {
    return <p>Verifying admin access...</p>;
  }

  if (authzErr) {
    return (
      <div className="admin-login">
        <h1>Admin login</h1>
        <p role="status">
          Could not verify admin access: {authzErr} The admin check did
          not complete, so no dashboard data was loaded.
        </p>
        <p>
          <button
            className="btn"
            type="button"
            onClick={() => {
              setAuthzErr("");
              setProbeNonce((n) => n + 1);
            }}
          >
            Try again
          </button>{" "}
          <button className="btn secondary" type="button" onClick={logout}>
            Log out
          </button>
        </p>
      </div>
    );
  }

  if (admin === "no") {
    return (
      <div className="admin-login">
        <h1>Access denied</h1>
        {deniedMsg && <p role="status">{deniedMsg}</p>}
        <p>
          Your account ({user.email}) is signed in, but it is not an admin
          account for this directory. Only the admin account can use this
          dashboard. No dashboard data was loaded.
        </p>
        <p className="muted">
          If you are the site owner, sign in with the admin account created
          in the Supabase dashboard.
        </p>
        <button className="btn secondary" type="button" onClick={logout}>
          Log out
        </button>
      </div>
    );
  }

  return (
    <div className="admin-shell">
      <aside className="admin-sidebar">
        <a className="brand" href="/">
          <img src="/mark-green.png" alt="" width="35" height="28" />
          The AI Fact
        </a>
        <p className="muted">Admin &middot; {user.email}</p>
        <nav aria-label="Admin sections">
          {SECTIONS.map((s) => (
            <button
              key={s}
              type="button"
              className={section === s ? "admin-nav active" : "admin-nav"}
              onClick={() => {
                setSection(s);
                setMsg("");
              }}
            >
              {s}
            </button>
          ))}
        </nav>
        <button className="btn secondary" type="button" onClick={logout}>
          Log out
        </button>
        <p className="muted">
          <a href="/">View live site</a>
        </p>
      </aside>
      <div className="admin-main">
        <div className="admin-banner" role="note">
          <strong>Publishing:</strong> saving here stores the change in
          the database only. It is pending publication until the next site
          build and deploy. This dashboard cannot confirm a published
          status, so treat every saved change as pending until you check
          the live site.
        </div>
        <h1>{section}</h1>
        {msg && <p role="status">{msg}</p>}
        {section === "Dashboard" && <DashboardSection />}
        {section === "Tools" && <ToolsSection setMsg={setMsg} />}
        {section === "Add Tool" && (
          <AddToolSection
            setMsg={setMsg}
            goTools={() => setSection("Tools")}
            prefill={prefill}
          />
        )}
        {section === "Submissions" && (
          <SubmissionsSection
            setMsg={setMsg}
            onApprove={(p) => {
              setPrefill(p);
              setSection("Add Tool");
            }}
          />
        )}
        {section === "Newsletter" && <NewsletterSection setMsg={setMsg} />}
        {section === "Price Changes" && <PriceChangesSection />}
        {section === "Metadata" && <MetadataSection />}
        {section === "Site Settings" && (
          <SettingsSection setMsg={setMsg} />
        )}
      </div>
    </div>
  );
}

function DashboardSection() {
  const [stats, setStats] = useState(null);
  const [newest, setNewest] = useState([]);
  const [latest, setLatest] = useState([]);
  const [err, setErr] = useState("");
  const [listErr, setListErr] = useState("");

  useEffect(() => {
    (async () => {
      const { stats: s, error } = await loadDashboardStats(supabase);
      if (error) {
        setErr(error);
        return;
      }
      setStats(s);
      const n = await loadNewestTools(supabase);
      if (n.error) setListErr(n.error);
      else setNewest(n.items);
      const l = await loadLatestChanges(supabase);
      if (l.error) {
        setListErr((prev) => (prev ? prev + " " + l.error : l.error));
      } else {
        setLatest(l.items);
      }
    })();
  }, []);

  if (err) return <p role="status">{err}</p>;
  if (!stats) return <p>Loading stats...</p>;

  const cards = [
    ["Total tools", stats.total],
    ["With a free plan", stats.free],
    ["No free plan", stats.noFree],
    ["Free bans commercial use", stats.blocked],
    ["Commercial allowed on free", stats.allowed],
    ["Commercial allowed with conditions", stats.condAllowed],
    ["Commercial use not confirmed", stats.notConfirmed],
    ["Paid plans only", stats.paidOnly],
    ["Newsletter subscribers", stats.subscribers],
    ["Pending submissions", stats.pending],
    ["Price changes this month", stats.changesMonth],
  ];
  return (
    <>
      <div className="admin-stats">
        {cards.map(([label, value]) => (
          <div className="admin-stat" key={label}>
            <strong>{value}</strong>
            <span>{label}</span>
          </div>
        ))}
      </div>
      <h2>Newest tools</h2>
      {newest.length === 0 ? (
        <p className="muted">No tools yet.</p>
      ) : (
        <ul>
          {newest.map((t) => (
            <li key={t.slug}>
              {t.name} ({t.category}) &middot; added {t.added_at || "unknown"}
            </li>
          ))}
        </ul>
      )}
      <h2>Latest price changes</h2>
      {latest.length === 0 ? (
        <p className="muted">No price changes logged yet.</p>
      ) : (
        <ul>
          {latest.map((c) => (
            <li key={c.id}>
              {c.change_date ? `${c.change_date}: ` : ""}
              {c.change_text}
            </li>
          ))}
        </ul>
      )}
      {listErr && <p role="status">{listErr}</p>}
    </>
  );
}

function ToolsSection({ setMsg }) {
  const [tools, setTools] = useState(null);
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("");
  const [freeFilter, setFreeFilter] = useState("");
  const [commFilter, setCommFilter] = useState("");
  const [selected, setSelected] = useState(null);
  const [err, setErr] = useState("");

  useEffect(() => {
    supabase
      .from("tools")
      .select("slug, name, category, has_free, comm_status, paid_label, last_checked")
      .order("name")
      .then(({ data, error }) => {
        if (error) setErr("Could not load tools: " + error.message);
        else setTools(data || []);
      });
  }, []);

  if (err) return <p role="status">{err}</p>;
  if (!tools) return <p>Loading tools...</p>;

  if (selected) {
    return (
      <ToolDetail
        slug={selected}
        onBack={() => setSelected(null)}
        setMsg={setMsg}
      />
    );
  }

  const categories = [...new Set(tools.map((t) => t.category))].sort();
  const filtered = filterTools(tools, { q, cat, freeFilter, commFilter });

  return (
    <>
      <div className="search-row">
        <input
          type="search"
          placeholder="Search tools..."
          value={q}
          onChange={(e) => setQ(e.target.value)}
          aria-label="Search tools"
        />
        <select
          value={cat}
          onChange={(e) => setCat(e.target.value)}
          aria-label="Filter by category"
        >
          <option value="">All categories</option>
          {categories.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <select
          value={freeFilter}
          onChange={(e) => setFreeFilter(e.target.value)}
          aria-label="Filter by free plan"
        >
          <option value="">Free plan: all</option>
          <option value="yes">Has a free plan</option>
          <option value="no">No free plan</option>
        </select>
        <select
          value={commFilter}
          onChange={(e) => setCommFilter(e.target.value)}
          aria-label="Filter by commercial use"
        >
          <option value="">Commercial use: all</option>
          {COMM_STATUSES.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </select>
      </div>
      <p className="muted">
        Showing {filtered.length} of {tools.length} tools.
      </p>
      <div className="admin-table-wrap">
        <table className="admin-table">
          <thead>
            <tr>
              <th>Tool</th>
              <th>Category</th>
              <th>Free</th>
              <th>Commercial</th>
              <th>First paid</th>
              <th>Checked</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((t) => (
              <tr key={t.slug}>
                <td>
                  <button
                    type="button"
                    className="admin-link"
                    onClick={() => setSelected(t.slug)}
                  >
                    {t.name}
                  </button>
                </td>
                <td>{t.category}</td>
                <td>{t.has_free ? "Yes" : "No"}</td>
                <td>{commStatusLabel(t.comm_status)}</td>
                <td>{t.paid_label || "-"}</td>
                <td>{t.last_checked || "-"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function ToolDetail({ slug, onBack, setMsg }) {
  const [tool, setTool] = useState(null);
  const [form, setForm] = useState(null);
  const [source, setSource] = useState("");
  const [reverify, setReverify] = useState(false);
  const [history, setHistory] = useState([]);
  const [saving, setSaving] = useState(false);
  const [loadErr, setLoadErr] = useState("");
  const [err, setErr] = useState("");

  useEffect(() => {
    (async () => {
      const { data, error } = await supabase
        .from("tools")
        .select("*")
        .eq("slug", slug)
        .single();
      if (error) {
        setLoadErr("Could not load tool: " + error.message);
        return;
      }
      setTool(data);
      const f = {};
      FACT_FIELDS.forEach((fld) => {
        f[fld.key] = fld.key === "card_required" ? (data[fld.key] ?? null) : (data[fld.key] ?? "");
      });
      setForm(f);
      const { data: h } = await supabase
        .from("price_changes")
        .select("id, change_text, change_date, created_at")
        .eq("tool_slug", slug)
        .order("change_date", { ascending: false });
      setHistory(h || []);
    })();
  }, [slug]);

  async function save(e) {
    e.preventDefault();
    setSaving(true);
    setErr("");
    const result = await saveToolFacts(supabase, {
      slug,
      tool,
      form,
      factFields: FACT_FIELDS,
      reverify,
      source,
    });
    if (!result.saved) {
      if (result.reason === "no-changes") {
        setErr(
          "No changes to save. Edit a fact, or tick 'Mark re-verified today' and supply the source URL if you checked the facts against the official page."
        );
      } else {
        setErr(result.error);
      }
      setSaving(false);
      return;
    }
    setTool({ ...tool, ...result.patch });
    setReverify(false);
    setSource("");
    // History is written by the database trigger in the same
    // transaction as the save, so reload the history list after any
    // save that changed facts, to show the trigger-written row. A
    // failed save returns saved: false and never claims history was
    // written: the trigger failure aborts the tool update too.
    if (result.changes.length > 0) {
      const { data: h } = await supabase
        .from("price_changes")
        .select("id, change_text, change_date, created_at")
        .eq("tool_slug", slug)
        .order("change_date", { ascending: false });
      setHistory(h || []);
    }
    setMsg(
      result.changes.length > 0
        ? `Saved ${tool.name}. Changed: ${result.changes.map((c) => c.label).join(", ")}. History is written by the database trigger in the same transaction.`
        : `Marked ${tool.name} as re-verified today. No facts changed.`
    );
    setSaving(false);
  }

  async function removeTool() {
    if (
      !window.confirm(
        `Delete ${tool.name}? This removes the tool from the directory and cannot be undone.`
      )
    )
      return;
    const result = await deleteTool(supabase, slug);
    if (!result.ok) {
      setErr(result.error);
      return;
    }
    setMsg(`Deleted ${tool.name}.`);
    onBack();
  }

  if (loadErr) return <p role="status">{loadErr}</p>;
  if (!tool || !form) return <p>Loading tool...</p>;

  return (
    <>
      <p>
        <button type="button" className="admin-link" onClick={onBack}>
          &larr; All tools
        </button>
      </p>
      <h2>
        {tool.name} <span className="muted">({tool.slug})</span>
      </h2>
      <p className="muted">
        {tool.category} &middot; {tool.vendor || ""} &middot;{" "}
        <a href={tool.official_url} target="_blank" rel="noreferrer">
          Official pricing page
        </a>{" "}
        &middot; last checked {tool.last_checked || "unknown"}
      </p>
      <p className="muted">
        Website:{" "}
        {tool.website ? (
          <a href={tool.website} target="_blank" rel="noreferrer">
            {tool.website}
          </a>
        ) : (
          "not set"
        )}{" "}
        &middot; Logo URL: {tool.logo_url || "not set"}
      </p>
      <p className="muted">
        Website and logo URL are editable below. Leave either blank to
        store no value. Editing a fact does not change the last checked
        date; only a re-verification with a source does.
      </p>
      {err && <p role="status">{err}</p>}
      <form onSubmit={save}>
        {FACT_FIELDS.map((fld) => (
          <div className="form-field" key={fld.key}>
            <label htmlFor={`edit-${fld.key}`}>{fld.label}</label>
            {fld.type === "textarea" ? (
              <textarea
                id={`edit-${fld.key}`}
                value={form[fld.key]}
                onChange={(e) =>
                  setForm({ ...form, [fld.key]: e.target.value })
                }
                rows={4}
              />
            ) : fld.type === "select" || fld.type === "tristate" ? (
              <select
                id={`edit-${fld.key}`}
                value={fld.type === "tristate" ? (form[fld.key] === null ? "unknown" : String(form[fld.key])) : form[fld.key]}
                onChange={(e) =>
                  setForm({ ...form, [fld.key]: fld.type === "tristate" ? (e.target.value === "unknown" ? null : e.target.value === "true") : e.target.value })
                }
              >
                {fld.type === "tristate" ? (<><option value="unknown">Not stated</option><option value="true">Yes</option><option value="false">No</option></>) : COMM_STATUSES.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label} ({s.value})
                  </option>
                ))}
              </select>
            ) : (
              <input
                id={`edit-${fld.key}`}
                type={
                  fld.type === "number"
                    ? "number"
                    : fld.type === "url"
                      ? "url"
                      : "text"
                }
                step={fld.type === "number" ? "0.01" : undefined}
                value={form[fld.key]}
                onChange={(e) =>
                  setForm({ ...form, [fld.key]: e.target.value })
                }
              />
            )}
          </div>
        ))}
        <div className="form-field">
          <label htmlFor="edit-source">
            Source URL for this save (official pricing page)
          </label>
          <input
            id="edit-source"
            type="url"
            value={source}
            onChange={(e) => setSource(e.target.value)}
            placeholder="https://example.com/pricing"
          />
          {reverify && !source.trim() && (
            <p role="status" className="admin-warning">
              A source URL is required to mark a tool re-verified. The
              checked date only advances when a source is supplied.
            </p>
          )}
        </div>
        <div className="form-field">
          <label>
            <input
              type="checkbox"
              checked={reverify}
              onChange={(e) => setReverify(e.target.checked)}
            />{" "}
            Mark re-verified today (the checked date only advances when a
            source is supplied)
          </label>
        </div>
        <button className="btn" type="submit" disabled={saving}>
          {saving ? "Saving..." : "Save facts"}
        </button>
      </form>
      <p>
        <button
          type="button"
          className="btn secondary"
          onClick={removeTool}
        >
          Delete tool
        </button>
      </p>
      <h2>Fact-change history</h2>
      {history.length === 0 ? (
        <p className="muted">No changes logged for this tool yet.</p>
      ) : (
        <ul>
          {history.map((h) => (
            <li key={h.id}>
              {h.change_date ? `${h.change_date}: ` : ""}
              {h.change_text}
            </li>
          ))}
        </ul>
      )}
      <p className="muted">
        Note: the tool update and the history entry are one transaction:
        the database trigger writes the history row when the tool is
        saved, so a failed save writes neither. If a save fails, the
        error above says so and nothing was written.
      </p>
    </>
  );
}

function AddToolSection({ setMsg, goTools, prefill }) {
  const empty = {
    slug: "",
    name: "",
    category: "Chat & Writing",
    vendor: "",
    official_url: "",
    logo_url: "",
    free_detail: "",
    free_short: "",
    paid_label: "",
    paid_num: "",
    comm_status: "na",
    comm_label: "",
    catch_text: "",
    best_for: "",
    has_free: true,
    card_required: null,
  };
  const [form, setForm] = useState(prefill || empty);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    if (prefill) setForm({ ...empty, ...prefill });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefill && prefill.slug]);

  function set(key, value) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  async function save(e) {
    e.preventDefault();
    setErr("");
    setSaving(true);
    const result = await addTool(supabase, form);
    setSaving(false);
    if (!result.ok) {
      setErr(result.errors.join(" "));
      return;
    }
    setMsg(
      `${result.name} added to the database. It goes live on the site after the next build and deploy.`
    );
    goTools();
  }

  return (
    <form onSubmit={save}>
      {err && <p role="status">{err}</p>}
      <div className="form-field">
        <label htmlFor="add-slug">Slug (used in the review URL)</label>
        <input
          id="add-slug"
          value={form.slug}
          onChange={(e) => set("slug", e.target.value)}
          placeholder="tool-name"
          required
        />
      </div>
      <div className="form-field">
        <label htmlFor="add-name">Tool name</label>
        <input
          id="add-name"
          value={form.name}
          onChange={(e) => set("name", e.target.value)}
          required
        />
      </div>
      <div className="form-field">
        <label htmlFor="add-category">Category</label>
        <select
          id="add-category"
          value={form.category}
          onChange={(e) => set("category", e.target.value)}
        >
          {TOOL_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </div>
      <div className="form-field">
        <label htmlFor="add-url">Official pricing page URL</label>
        <input
          id="add-url"
          type="url"
          value={form.official_url}
          onChange={(e) => set("official_url", e.target.value)}
          placeholder="https://example.com/pricing"
          required
        />
      </div>
      <div className="form-field">
        <label htmlFor="add-logo-url">Logo URL (optional)</label>
        <input
          id="add-logo-url"
          type="url"
          value={form.logo_url}
          onChange={(e) => set("logo_url", e.target.value)}
          placeholder="https://example.com/logo.png"
        />
      </div>
      <div className="form-field">
        <label htmlFor="add-free-detail">Free detail</label>
        <textarea
          id="add-free-detail"
          value={form.free_detail}
          onChange={(e) => set("free_detail", e.target.value)}
          rows={3}
        />
      </div>
      <div className="form-field">
        <label htmlFor="add-free-short">Free (short)</label>
        <input
          id="add-free-short"
          value={form.free_short}
          onChange={(e) => set("free_short", e.target.value)}
        />
      </div>
      <div className="form-field">
        <label htmlFor="add-paid-label">First paid plan</label>
        <input
          id="add-paid-label"
          value={form.paid_label}
          onChange={(e) => set("paid_label", e.target.value)}
        />
      </div>
      <div className="form-field">
        <label htmlFor="add-paid-num">First paid price (number)</label>
        <input
          id="add-paid-num"
          type="number"
          step="0.01"
          value={form.paid_num}
          onChange={(e) => set("paid_num", e.target.value)}
        />
      </div>
      <div className="form-field">
        <label htmlFor="add-comm-status">
          Commercial use on free
        </label>
        <select
          id="add-comm-status"
          value={form.comm_status}
          onChange={(e) => set("comm_status", e.target.value)}
        >
          {COMM_STATUSES.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label} ({s.value})
            </option>
          ))}
        </select>
      </div>
      <div className="form-field">
        <label htmlFor="add-comm-label">Commercial label</label>
        <input
          id="add-comm-label"
          value={form.comm_label}
          onChange={(e) => set("comm_label", e.target.value)}
        />
      </div>
      <div className="form-field">
        <label htmlFor="add-catch">Catch</label>
        <textarea
          id="add-catch"
          value={form.catch_text}
          onChange={(e) => set("catch_text", e.target.value)}
          rows={3}
        />
      </div>
      <div className="form-field">
        <label htmlFor="add-best-for">Best for</label>
        <input
          id="add-best-for"
          value={form.best_for}
          onChange={(e) => set("best_for", e.target.value)}
        />
      </div>
      <div className="form-field">
        <label>
          <input
            type="checkbox"
            checked={form.has_free}
            onChange={(e) => set("has_free", e.target.checked)}
          />{" "}
          Has a free plan
        </label>
      </div>
      <div className="form-field">
        <label>
          <select
            value={form.card_required === null ? "unknown" : String(form.card_required)}
            onChange={(e) => set("card_required", e.target.value === "unknown" ? null : e.target.value === "true")}
          >
            <option value="unknown">Not stated</option>
            <option value="true">Yes</option>
            <option value="false">No</option>
          </select>{" "}
          Card required for free
        </label>
      </div>
      <button className="btn" type="submit" disabled={saving}>
        {saving ? "Adding..." : "Add tool"}
      </button>
    </form>
  );
}

function SubmissionsSection({ setMsg, onApprove }) {
  const [list, setList] = useState(null);
  const [tools, setTools] = useState([]);
  const [loadErr, setLoadErr] = useState("");
  const [err, setErr] = useState("");
  const [rejectId, setRejectId] = useState(null);
  const [reason, setReason] = useState("");
  const [pubSlugs, setPubSlugs] = useState({});
  // Last publication check per submission id: { status, evidence }.
  // status is "published", "pending" (Pending Publication: slug absent
  // from the live catalog) or "unknown" (Publication Unknown: the live
  // catalog check failed). Nothing is marked published unless the live
  // catalog check says published.
  const [pubResults, setPubResults] = useState({});
  const [q, setQ] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [history, setHistory] = useState([]);

  async function load() {
    const { data, error } = await supabase
      .from("submissions")
      .select("*")
      .order("created_at", { ascending: false });
    if (error) {
      setLoadErr("Could not load submissions: " + error.message);
      return;
    }
    setList(data || []);
    const { data: t } = await supabase
      .from("tools")
      .select("slug, name, official_url, website");
    setTools(t || []);
    const { data: h } = await supabase
      .from("submission_review_history")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(100);
    setHistory(h || []);
  }

  useEffect(() => {
    load();
  }, []);

  async function approve(s) {
    const result = await approveSubmission(supabase, s);
    if (!result.ok) {
      setErr(result.error);
      return;
    }
    setMsg(
      "Submission approved. Add the tool with verified facts; nothing is published yet."
    );
    onApprove(result.prefill);
  }

  async function reject(id) {
    const result = await rejectSubmission(supabase, id, reason);
    if (!result.ok) {
      setErr(result.error);
      return;
    }
    setReason("");
    setRejectId(null);
    setMsg("Submission rejected.");
    load();
  }

  async function markPublished(s) {
    const slug = String(pubSlugs[s.id] || "").trim();
    if (!slug) {
      setErr("Enter the published tool slug first.");
      return;
    }
    setErr("");
    const result = await markSubmissionPublished(supabase, s.id, slug);
    setPubResults((prev) => ({ ...prev, [s.id]: result }));
    if (!result.ok) {
      // Pending Publication (slug not in the live catalog) and
      // Publication Unknown (live catalog check failed) both leave the
      // submission unmarked; the error text says which one it is.
      setErr(result.error);
      return;
    }
    setMsg(
      `Submission marked published as ${result.published_slug} on ${result.published_at}. Evidence: ${result.published_evidence}`
    );
    load();
  }

  if (loadErr) return <p role="status">{loadErr}</p>;
  if (!list) return <p>Loading submissions...</p>;
  if (list.length === 0) return <p>No submissions yet.</p>;

  return (
    <>
      <p className="muted">
        Approving only marks the submission approved and opens the Add Tool
        form. Nothing publishes until the admin saves verified facts from
        the official source. Mark published checks the live site sitemap
        for the tool review page: a slug in the database but not on the
        live site stays Pending Publication, and a failed live check
        stays Publication Unknown. Nothing is marked published without
        that live evidence.
      </p>
      {err && <p role="status">{err}</p>}
      <p>{REVIEW_STATUSES.map((x) => `${x.label}: ${statusCounts(list)[x.value]}`).join(" · ")}</p>
      <p><input type="search" placeholder="Search submissions" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search submissions" />{" "}
      <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} aria-label="Status filter"><option value="all">All statuses</option>{REVIEW_STATUSES.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}</select></p>
      <p className="muted">Persistent review history: {history.length ? history.map((h) => `#${h.submission_id} ${h.from_status} to ${h.to_status} at ${h.created_at}`).join("; ") : "no review decisions recorded yet"}</p>
      <ul className="admin-list">
        {filterQueue(list, { q, status: statusFilter }).map((s) => {
          const check = checkSubmission(s, tools, list);
          return (
            <li key={s.id} className="admin-list-item">
              <strong>{s.name || "(no name)"}</strong> &middot;{" "}
              {s.url ? (
                <a href={s.url} target="_blank" rel="noreferrer">
                  {s.url}
                </a>
              ) : (
                "(no URL)"
              )}
              <br />
              <span className="muted">
                {s.category || "No category"} &middot; {s.status} &middot;{" "}
                {new Date(s.created_at).toLocaleDateString()}
              </span>
              {s.notes && <p>{s.notes}</p>}
              {s.status === "rejected" && s.reason && (
                <p className="muted">Rejection reason: {s.reason}</p>
              )}
              {s.status === "approved" && s.reason && (
                <p className="muted">Approval note: {s.reason}</p>
              )}
              {s.status === "approved" && s.published_slug && (
                <p className="muted">
                  Published as {s.published_slug}
                  {s.published_at ? ` on ${s.published_at}` : ""}
                  {s.published_evidence
                    ? ` Evidence: ${s.published_evidence}`
                    : ""}
                </p>
              )}
              {s.status === "approved" && pubResults[s.id] && (
                <p className="muted" role="status">
                  {pubResults[s.id].status === "published"
                    ? `Published with evidence: ${pubResults[s.id].published_evidence || ""}`
                    : pubResults[s.id].status === "pending"
                      ? "Pending Publication: the slug is not in the live catalog yet. Not marked published."
                      : pubResults[s.id].status === "unknown"
                        ? "Publication Unknown: the live catalog check failed, so nothing was marked published."
                        : ""}
                </p>
              )}
              {s.status === "approved" && (
                <p>
                  <input
                    type="text"
                    placeholder="Published tool slug"
                    value={pubSlugs[s.id] || ""}
                    onChange={(e) =>
                      setPubSlugs((prev) => ({
                        ...prev,
                        [s.id]: e.target.value,
                      }))
                    }
                    aria-label={`Published tool slug for ${s.name || "submission"}`}
                  />{" "}
                  <button
                    type="button"
                    className="btn"
                    onClick={() => markPublished(s)}
                  >
                    Mark published
                  </button>
                </p>
              )}
              {check.issues.map((i) => (
                <p key={i} className="admin-warning" role="status">
                  Needs attention: {i}
                </p>
              ))}
              {check.warnings.map((w) => (
                <p key={w} className="admin-warning">
                  {w}
                </p>
              ))}
              {(TRANSITIONS[displayStatus(s)] || []).filter((t) => t !== "approved" && t !== "rejected").length > 0 && (
                <p>{(TRANSITIONS[displayStatus(s)] || []).filter((t) => t !== "approved" && t !== "rejected").map((t) => (
                  <span key={t}><button type="button" className="btn secondary" onClick={async () => { const r = await transitionSubmission(supabase, s, t, reason || "Review update"); if (!r.ok) setErr(r.error); else { load(); } }}>{REVIEW_STATUSES.find((x) => x.value === t)?.label}</button>{" "}</span>
                ))}</p>
              )}
              <p className="muted">Fact sheet: slug {buildFactSheet(s).slug || "(none)"}, card requirement unknown (null) until verified. QA: {validateFactSheet(buildFactSheet(s, { sourceVerified: true }), tools, list, s).errors.join(" ") || "pass"}</p>
              {(s.status === "pending" || s.status === "under_review") && (
                <p>
                  <button
                    type="button"
                    className="btn"
                    disabled={check.issues.length > 0}
                    title={
                      check.issues.length > 0
                        ? "Fix the missing or invalid name or URL before approving."
                        : "Mark approved and open the Add Tool form."
                    }
                    onClick={() => approve(s)}
                  >
                    Approve (add tool)
                  </button>{" "}
                  <button
                    type="button"
                    className="btn secondary"
                    onClick={() => setRejectId(s.id)}
                  >
                    Reject
                  </button>
                </p>
              )}
              {rejectId === s.id && (
                <p>
                  <input
                    type="text"
                    placeholder="Reason (optional)"
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    aria-label="Rejection reason"
                  />{" "}
                  <button
                    type="button"
                    className="btn"
                    onClick={() => reject(s.id)}
                  >
                    Confirm rejection
                  </button>
                </p>
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}

function NewsletterSection({ setMsg }) {
  const [subs, setSubs] = useState(null);
  const [q, setQ] = useState("");
  const [loadErr, setLoadErr] = useState("");
  const [err, setErr] = useState("");

  async function load() {
    const { data, error } = await supabase
      .from("newsletter_subscribers")
      .select("id, email, source, created_at")
      .order("created_at", { ascending: false });
    if (error) setLoadErr("Could not load subscribers: " + error.message);
    else setSubs(data || []);
  }

  useEffect(() => {
    load();
  }, []);

  function exportCsv() {
    const shown = filterSubscribers(subs, q);
    if (!shown || shown.length === 0) return;
    const rows = [["email", "source", "created_at"]].concat(
      shown.map((s) => [s.email, s.source || "", s.created_at])
    );
    const csv = rows.map((r) => r.map(csvEscape).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `theaifact-newsletter-${today()}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  async function remove(id, emailAddr) {
    if (!window.confirm(`Delete ${emailAddr}?`)) return;
    const { data, error } = await supabase
      .from("newsletter_subscribers")
      .delete()
      .eq("id", id)
      .select("id");
    if (error) {
      setErr("Delete failed: " + error.message);
      return;
    }
    if (!data || data.length === 0) {
      setErr(
        "Delete failed: no subscriber was deleted. Check admin authorization and try again."
      );
      return;
    }
    setMsg("Subscriber deleted.");
    load();
  }

  if (loadErr) return <p role="status">{loadErr}</p>;
  if (!subs) return <p>Loading subscribers...</p>;

  const shown = filterSubscribers(subs, q);

  return (
    <>
      <p>
        <strong>{shown.length}</strong> of {subs.length} subscriber
        {subs.length === 1 ? "" : "s"} shown.
      </p>
      <div className="search-row">
        <input
          type="search"
          placeholder="Search by email or source..."
          value={q}
          onChange={(e) => setQ(e.target.value)}
          aria-label="Search subscribers"
        />
      </div>
      <p>
        <button
          type="button"
          className="btn"
          onClick={exportCsv}
          disabled={shown.length === 0}
        >
          Export CSV (shown)
        </button>
      </p>
      <p className="muted">
        Addresses are shown here only, for the digest. Never publish them.
      </p>
      {err && <p role="status">{err}</p>}
      {shown.length === 0 ? (
        <p>No subscribers match.</p>
      ) : (
        <ul className="admin-list">
          {shown.map((s) => (
            <li key={s.id}>
              {s.email} &middot;{" "}
              <span className="muted">
                {s.source || "unknown"} &middot;{" "}
                {new Date(s.created_at).toLocaleDateString()}
              </span>{" "}
              <button
                type="button"
                className="admin-link"
                onClick={() => remove(s.id, s.email)}
              >
                Delete
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function PriceChangesSection() {
  const [list, setList] = useState(null);
  const [err, setErr] = useState("");

  useEffect(() => {
    supabase
      .from("price_changes")
      .select("id, tool_slug, change_text, change_date")
      .order("change_date", { ascending: false })
      .limit(100)
      .then(({ data, error }) => {
        if (error) setErr("Could not load price changes: " + error.message);
        else setList(data || []);
      });
  }, []);

  if (err) return <p role="status">{err}</p>;
  if (!list) return <p>Loading price changes...</p>;
  if (list.length === 0) return <p>No price changes logged yet.</p>;

  return (
    <ul>
      {list.map((c) => (
        <li key={c.id}>
          {c.change_date ? `${c.change_date}: ` : ""}
          {c.change_text}
        </li>
      ))}
    </ul>
  );
}

function SettingsSection({ setMsg }) {
  const [ga4, setGa4] = useState("");
  const [gsc, setGsc] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [loadErr, setLoadErr] = useState("");
  const [err, setErr] = useState("");
  const [saving, setSaving] = useState(false);

  async function load() {
    setLoadErr("");
    const { values, error } = await loadSettings(supabase);
    if (error) {
      setLoadErr(error);
      return;
    }
    setGa4(values.ga4_measurement_id || "");
    setGsc(values.gsc_status || "");
    setLoaded(true);
  }

  useEffect(() => {
    load();
  }, []);

  async function save(e) {
    e.preventDefault();
    const guard = canSaveSettings(loaded, loadErr, ga4);
    if (!guard.ok) {
      setErr(guard.reason);
      return;
    }
    setSaving(true);
    setErr("");
    const { error } = await supabase.from("site_settings").upsert([
      { key: "ga4_measurement_id", value: ga4.trim() },
      { key: "gsc_status", value: gsc.trim() },
    ]);
    if (error) setErr("Save failed: " + error.message);
    else setMsg("Site settings saved.");
    setSaving(false);
  }

  if (!loaded && !loadErr) return <p>Loading settings...</p>;

  if (loadErr) {
    return (
      <>
        <p role="status">{loadErr}</p>
        <p className="muted">
          Saving is disabled until settings load, so a failed load cannot
          overwrite the stored values.
        </p>
        <button className="btn" type="button" onClick={load}>
          Try again
        </button>
      </>
    );
  }

  const guard = canSaveSettings(loaded, loadErr, ga4);

  return (
    <form onSubmit={save}>
      {err && <p role="status">{err}</p>}
      <div className="form-field">
        <label htmlFor="set-ga4">GA4 measurement ID</label>
        <input
          id="set-ga4"
          value={ga4}
          onChange={(e) => setGa4(e.target.value)}
          placeholder="G-XXXXXXXXXX"
        />
      </div>
      <div className="form-field">
        <label htmlFor="set-gsc">Google Search Console status</label>
        <textarea
          id="set-gsc"
          value={gsc}
          onChange={(e) => setGsc(e.target.value)}
          rows={3}
        />
      </div>
      {!guard.ok && <p className="muted">{guard.reason}</p>}
      <button className="btn" type="submit" disabled={saving || !guard.ok}>
        {saving ? "Saving..." : "Save settings"}
      </button>
    </form>
  );
}

// Task 08 local pilot: preview and approval state only. Approving here
// records a local decision; it writes nothing to the database and
// publishes nothing. Production application needs separate approval.
function MetadataSection() {
  const [decisions, setDecisions] = useState({});
  return (
    <div>
      <p className="muted">Website and logo candidates from official sources. Local pilot only, nothing is saved or published from this section yet.</p>
      <div className="admin-table-wrap"><table className="admin-table">
        <thead><tr><th>Logo</th><th>Tool</th><th>Homepage</th><th>Status</th><th>Decision</th></tr></thead>
        <tbody>{metadataCandidates.map((c) => (
          <tr key={c.slug}>
            <td>{c.logoSourceUrl ? <img src={c.logoSourceUrl} alt="" width={32} height={32} loading="lazy" /> : "Fallback initials"}</td>
            <td>{c.name}</td>
            <td>{c.homepage || "Not found"}</td>
            <td>{c.status}{c.checkedAt ? ` (${c.checkedAt})` : ""}</td>
            <td>
              <button type="button" disabled={c.status !== "candidate"} onClick={() => setDecisions({ ...decisions, [c.slug]: "approved" })}>Approve</button>{" "}
              <button type="button" onClick={() => setDecisions({ ...decisions, [c.slug]: "rejected" })}>Reject</button>{" "}
              {decisions[c.slug] || ""}
            </td>
          </tr>))}</tbody>
      </table></div>
    </div>
  );
}
