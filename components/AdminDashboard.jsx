"use client";

import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";

const FACT_FIELDS = [
  { key: "free_detail", label: "Free detail", type: "textarea" },
  { key: "free_short", label: "Free (short)", type: "text" },
  { key: "paid_label", label: "First paid plan", type: "text" },
  { key: "paid_num", label: "First paid price (number)", type: "number" },
  { key: "comm_status", label: "Commercial use on free (yes/no/na)", type: "text" },
  { key: "comm_label", label: "Commercial label", type: "text" },
  { key: "catch_text", label: "Catch", type: "textarea" },
  { key: "best_for", label: "Best for", type: "text" },
];

const SECTIONS = [
  "Dashboard",
  "Tools",
  "Add Tool",
  "Submissions",
  "Newsletter",
  "Price Changes",
  "Site Settings",
];

function today() {
  return new Date().toISOString().slice(0, 10);
}

function firstOfMonth() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
}

function csvEscape(v) {
  const s = String(v ?? "");
  return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

export default function AdminDashboard() {
  const [user, setUser] = useState(null);
  const [checking, setChecking] = useState(true);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loginMsg, setLoginMsg] = useState("");
  const [section, setSection] = useState("Dashboard");
  const [prefill, setPrefill] = useState(null);
  const [msg, setMsg] = useState("");

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setUser(data.session?.user ?? null);
      setChecking(false);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_e, session) => {
      setUser(session?.user ?? null);
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  async function login(e) {
    e.preventDefault();
    setLoginMsg("");
    const { error } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    if (error) setLoginMsg("Sign in failed: " + error.message);
  }

  async function logout() {
    await supabase.auth.signOut();
    setSection("Dashboard");
  }

  if (checking) return <p>Loading admin...</p>;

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

  useEffect(() => {
    (async () => {
      const [t, f, nf, b, s, p, pc] = await Promise.all([
        supabase.from("tools").select("slug", { count: "exact", head: true }),
        supabase.from("tools").select("slug", { count: "exact", head: true }).eq("has_free", true),
        supabase.from("tools").select("slug", { count: "exact", head: true }).eq("has_free", false),
        supabase.from("tools").select("slug", { count: "exact", head: true }).eq("comm_status", "no"),
        supabase.from("newsletter_subscribers").select("id", { count: "exact", head: true }),
        supabase.from("submissions").select("id", { count: "exact", head: true }).eq("status", "pending"),
        supabase.from("price_changes").select("id", { count: "exact", head: true }).gte("change_date", firstOfMonth()),
      ]);
      const bad = [t, f, nf, b, s, p, pc].find((r) => r.error);
      if (bad) {
        setErr("Could not load stats: " + bad.error.message);
        return;
      }
      setStats({
        total: t.count ?? 0,
        free: f.count ?? 0,
        noFree: nf.count ?? 0,
        blocked: b.count ?? 0,
        subscribers: s.count ?? 0,
        pending: p.count ?? 0,
        changesMonth: pc.count ?? 0,
      });
      const { data: n } = await supabase
        .from("tools")
        .select("slug, name, category, added_at")
        .order("added_at", { ascending: false })
        .order("name")
        .limit(5);
      setNewest(n || []);
      const { data: l } = await supabase
        .from("price_changes")
        .select("id, tool_slug, change_text, change_date")
        .order("change_date", { ascending: false })
        .limit(5);
      setLatest(l || []);
    })();
  }, []);

  if (err) return <p role="status">{err}</p>;
  if (!stats) return <p>Loading stats...</p>;

  const cards = [
    ["Total tools", stats.total],
    ["With a free plan", stats.free],
    ["No free plan", stats.noFree],
    ["Free bans commercial use", stats.blocked],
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
      <ul>
        {newest.map((t) => (
          <li key={t.slug}>
            {t.name} ({t.category}) &middot; added {t.added_at || "unknown"}
          </li>
        ))}
      </ul>
      <h2>Latest price changes</h2>
      <ul>
        {latest.map((c) => (
          <li key={c.id}>
            {c.change_date ? `${c.change_date}: ` : ""}
            {c.change_text}
          </li>
        ))}
      </ul>
      <p className="muted">
        Edits made here are stored in the database. They reach the live site
        on the next site build and deploy.
      </p>
    </>
  );
}

function ToolsSection({ setMsg }) {
  const [tools, setTools] = useState(null);
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("");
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
  const filtered = tools.filter(
    (t) =>
      (!cat || t.category === cat) &&
      (!q || (t.name + " " + t.slug).toLowerCase().includes(q.toLowerCase()))
  );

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
              <th>Commercial ban</th>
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
                <td>{t.comm_status === "no" ? "Yes" : "No"}</td>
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
  const [history, setHistory] = useState([]);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    (async () => {
      const { data, error } = await supabase
        .from("tools")
        .select("*")
        .eq("slug", slug)
        .single();
      if (error) {
        setErr("Could not load tool: " + error.message);
        return;
      }
      setTool(data);
      const f = {};
      FACT_FIELDS.forEach((fld) => {
        f[fld.key] = data[fld.key] ?? "";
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
    const patch = { ...form };
    if (patch.paid_num === "" || patch.paid_num === null) patch.paid_num = null;
    else patch.paid_num = Number(patch.paid_num);
    patch.last_checked = today();
    const { error } = await supabase
      .from("tools")
      .update(patch)
      .eq("slug", slug);
    if (error) {
      setErr("Save failed: " + error.message);
      setSaving(false);
      return;
    }
    const changed = FACT_FIELDS.filter(
      (fld) => String(form[fld.key] ?? "") !== String(tool[fld.key] ?? "")
    ).map((fld) => fld.label);
    if (changed.length) {
      const note = `${tool.name}: ${changed.join(", ")} updated${source ? " (source: " + source + ")" : ""}.`;
      await supabase.from("price_changes").insert({
        tool_slug: slug,
        change_text: note,
        change_date: today(),
      });
      const { data: h } = await supabase
        .from("price_changes")
        .select("id, change_text, change_date, created_at")
        .eq("tool_slug", slug)
        .order("change_date", { ascending: false });
      setHistory(h || []);
    }
    setTool({ ...tool, ...patch });
    setMsg(`Saved ${tool.name}. Fact-checked ${today()}.`);
    setSaving(false);
  }

  if (err) return <p role="status">{err}</p>;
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
            ) : (
              <input
                id={`edit-${fld.key}`}
                type={fld.type === "number" ? "number" : "text"}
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
        </div>
        <button className="btn" type="submit" disabled={saving}>
          {saving ? "Saving..." : "Save facts"}
        </button>
      </form>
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
    free_detail: "",
    free_short: "",
    paid_label: "",
    paid_num: "",
    comm_status: "na",
    comm_label: "",
    catch_text: "",
    best_for: "",
    has_free: true,
    card_required: false,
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
    const slug = form.slug.trim().toLowerCase().replace(/[^a-z0-9-]/g, "-");
    if (!slug || !form.name.trim()) {
      setErr("Slug and tool name are required.");
      return;
    }
    setSaving(true);
    const { data: existing } = await supabase
      .from("tools")
      .select("slug")
      .eq("slug", slug)
      .maybeSingle();
    if (existing) {
      setErr(`Slug "${slug}" already exists. Pick a different slug.`);
      setSaving(false);
      return;
    }
    const row = {
      slug,
      name: form.name.trim(),
      category: form.category,
      vendor: form.vendor.trim() || form.name.trim(),
      official_url: form.official_url.trim() || null,
      website: null,
      free_detail: form.free_detail.trim() || null,
      free_short: form.free_short.trim() || null,
      paid_label: form.paid_label.trim() || null,
      paid_num: form.paid_num === "" ? null : Number(form.paid_num),
      comm_status: form.comm_status,
      comm_label: form.comm_label.trim() || null,
      catch_text: form.catch_text.trim() || null,
      best_for: form.best_for.trim() || null,
      has_free: form.has_free,
      card_required: form.card_required,
      added_at: today(),
      last_checked: today(),
    };
    try {
      row.website = row.official_url
        ? new URL(row.official_url).origin
        : null;
    } catch { /* leave null */ }
    const { error } = await supabase.from("tools").insert(row);
    if (error) {
      setErr("Add failed: " + error.message);
      setSaving(false);
      return;
    }
    setMsg(
      `${row.name} added to the database. It goes live on the site after the next build and deploy.`
    );
    setSaving(false);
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
          {[
            "Chat & Writing",
            "Image & Design",
            "Video & Audio",
            "Developer Tools",
            "Developer APIs",
            "Automation & Agents",
            "Marketing & SEO",
            "Meetings & Transcription",
            "Presentations",
            "Productivity",
            "Research",
            "Translation",
          ].map((c) => (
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
          Commercial use on free (yes / no / na)
        </label>
        <input
          id="add-comm-status"
          value={form.comm_status}
          onChange={(e) => set("comm_status", e.target.value)}
        />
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
      <button className="btn" type="submit" disabled={saving}>
        {saving ? "Adding..." : "Add tool"}
      </button>
    </form>
  );
}

function SubmissionsSection({ setMsg, onApprove }) {
  const [list, setList] = useState(null);
  const [err, setErr] = useState("");
  const [rejectId, setRejectId] = useState(null);
  const [reason, setReason] = useState("");

  async function load() {
    const { data, error } = await supabase
      .from("submissions")
      .select("*")
      .order("created_at", { ascending: false });
    if (error) setErr("Could not load submissions: " + error.message);
    else setList(data || []);
  }

  useEffect(() => {
    load();
  }, []);

  async function reject(id) {
    const { error } = await supabase
      .from("submissions")
      .update({ status: "rejected", reason: reason.trim() || null })
      .eq("id", id);
    if (error) {
      setErr("Reject failed: " + error.message);
      return;
    }
    setReason("");
    setRejectId(null);
    setMsg("Submission rejected.");
    load();
  }

  if (err) return <p role="status">{err}</p>;
  if (!list) return <p>Loading submissions...</p>;
  if (list.length === 0) return <p>No submissions yet.</p>;

  return (
    <ul className="admin-list">
      {list.map((s) => (
        <li key={s.id} className="admin-list-item">
          <strong>{s.name}</strong> &middot;{" "}
          <a href={s.url} target="_blank" rel="noreferrer">
            {s.url}
          </a>
          <br />
          <span className="muted">
            {s.category || "No category"} &middot; {s.status} &middot;{" "}
            {new Date(s.created_at).toLocaleDateString()}
          </span>
          {s.notes && <p>{s.notes}</p>}
          {s.reason && (
            <p className="muted">Rejection reason: {s.reason}</p>
          )}
          {s.status === "pending" && (
            <p>
              <button
                type="button"
                className="btn"
                onClick={() =>
                  onApprove({
                    name: s.name,
                    official_url: s.url,
                    category: s.category || "Chat & Writing",
                  })
                }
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
      ))}
    </ul>
  );
}

function NewsletterSection({ setMsg }) {
  const [subs, setSubs] = useState(null);
  const [err, setErr] = useState("");

  async function load() {
    const { data, error } = await supabase
      .from("newsletter_subscribers")
      .select("id, email, source, created_at")
      .order("created_at", { ascending: false });
    if (error) setErr("Could not load subscribers: " + error.message);
    else setSubs(data || []);
  }

  useEffect(() => {
    load();
  }, []);

  function exportCsv() {
    if (!subs || subs.length === 0) return;
    const rows = [["email", "source", "created_at"]].concat(
      subs.map((s) => [s.email, s.source || "", s.created_at])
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
    const { error } = await supabase
      .from("newsletter_subscribers")
      .delete()
      .eq("id", id);
    if (error) {
      setErr("Delete failed: " + error.message);
      return;
    }
    setMsg("Subscriber deleted.");
    load();
  }

  if (err) return <p role="status">{err}</p>;
  if (!subs) return <p>Loading subscribers...</p>;

  return (
    <>
      <p>
        <strong>{subs.length}</strong> subscriber
        {subs.length === 1 ? "" : "s"}.
      </p>
      <p>
        <button
          type="button"
          className="btn"
          onClick={exportCsv}
          disabled={subs.length === 0}
        >
          Export CSV
        </button>
      </p>
      <p className="muted">
        Addresses are shown here only, for the digest. Never publish them.
      </p>
      {subs.length === 0 ? (
        <p>No subscribers yet.</p>
      ) : (
        <ul className="admin-list">
          {subs.map((s) => (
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
  const [err, setErr] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    supabase
      .from("site_settings")
      .select("key, value")
      .then(({ data, error }) => {
        if (error) {
          setErr("Could not load settings: " + error.message);
          return;
        }
        const map = {};
        (data || []).forEach((r) => {
          map[r.key] = r.value;
        });
        setGa4(map.ga4_measurement_id || "");
        setGsc(map.gsc_status || "");
        setLoaded(true);
      });
  }, []);

  async function save(e) {
    e.preventDefault();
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

  if (!loaded && !err) return <p>Loading settings...</p>;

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
      <button className="btn" type="submit" disabled={saving}>
        {saving ? "Saving..." : "Save settings"}
      </button>
    </form>
  );
}
