"use client";

import { useState } from "react";
import { supabase } from "../../lib/supabase";

const KEY = "theaifact-tool-submissions";

export default function SubmitTool() {
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [category, setCategory] = useState("");
  const [notes, setNotes] = useState("");
  const [msg, setMsg] = useState("");

  async function submit(e) {
    e.preventDefault();
    if (!name.trim() || !url.trim()) {
      setMsg("Please add the tool name and its official website.");
      return;
    }
    const entry = {
      name: name.trim(),
      url: url.trim(),
      category: category || null,
      notes: notes.trim() || null,
      status: "pending",
    };
    // Save to Supabase so the admin dashboard can review it. If Supabase
    // is unreachable, fall back to this browser only (localStorage).
    let saved = false;
    try {
      const { error } = await supabase.from("submissions").insert(entry);
      saved = !error;
    } catch {
      saved = false;
    }
    if (!saved) {
      try {
        const list = JSON.parse(localStorage.getItem(KEY) || "[]");
        list.push({ ...entry, at: new Date().toISOString() });
        localStorage.setItem(KEY, JSON.stringify(list));
      } catch {
        setMsg("Could not save in this browser. Please try again.");
        return;
      }
    }
    setMsg(
      "Thanks. Your suggestion is stored as pending. It will be fact-checked against the official pricing page before it can go live, so it does not appear in the directory yet."
    );
    setName("");
    setUrl("");
    setCategory("");
    setNotes("");
  }

  return (
    <>
      <h1>Submit a Tool</h1>
      <p>
        Suggest an AI tool for the directory. Every submission is stored as{" "}
        <strong>pending</strong> and fact-checked against the tool&apos;s
        official pricing page before it can go live. Nothing submitted here
        appears in the directory until it is verified.
      </p>
      <form onSubmit={submit}>
        <div className="form-field">
          <label htmlFor="tool-name">Tool name</label>
          <input
            id="tool-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
          />
        </div>
        <div className="form-field">
          <label htmlFor="tool-url">Official website</label>
          <input
            id="tool-url"
            type="url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://example.com/pricing"
            required
          />
        </div>
        <div className="form-field">
          <label htmlFor="tool-category">Category</label>
          <select
            id="tool-category"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
          >
            <option value="">Pick a category</option>
            <option>Chat &amp; Writing</option>
            <option>Image &amp; Design</option>
            <option>Video &amp; Audio</option>
            <option>Developer Tools</option>
            <option>Developer APIs</option>
            <option>Automation &amp; Agents</option>
            <option>Marketing &amp; SEO</option>
            <option>Meetings &amp; Transcription</option>
            <option>Presentations</option>
            <option>Productivity</option>
            <option>Research</option>
            <option>Translation</option>
          </select>
        </div>
        <div className="form-field">
          <label htmlFor="tool-notes">What should we check? (optional)</label>
          <textarea
            id="tool-notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={4}
          />
        </div>
        <button className="btn" type="submit">
          Submit for verification
        </button>
      </form>
      {msg && <p role="status">{msg}</p>}
      <p className="note">
        Suggestions are stored centrally for review. If the save cannot reach
        the server, it is kept in this browser only for now.
      </p>
    </>
  );
}
