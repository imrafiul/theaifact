"use client";

import { useRef, useState } from "react";
import TurnstileWidget from "../../components/TurnstileWidget";
import {
  GENERIC_FORM_ERROR_MESSAGE,
  MAX_NAME_LENGTH,
  MAX_NOTES_LENGTH,
  MAX_URL_LENGTH,
  isHoneypotFilled,
  isThrottled,
  isTooFastSubmit,
  submitToolViaEdgeFunction,
  validateSubmission,
} from "../../lib/public-forms";

const SUBMIT_SUCCESS_MESSAGE =
  "Thanks. Your suggestion is stored as pending. It will be fact-checked against the official pricing page before it can go live, so it does not appear in the directory yet.";

export default function SubmitTool() {
  const [name, setName] = useState("");
  const [turnstileToken, setTurnstileToken] = useState("");
  const [turnstileReset, setTurnstileReset] = useState(0);
  const [url, setUrl] = useState("");
  const [category, setCategory] = useState("");
  const [notes, setNotes] = useState("");
  const [msg, setMsg] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [honeypot, setHoneypot] = useState("");
  const renderedAtRef = useRef(0);
  const lastCompletedRef = useRef(0);
  if (renderedAtRef.current === 0) renderedAtRef.current = Date.now();

  function clearForm() {
    setName("");
    setUrl("");
    setCategory("");
    setNotes("");
  }

  async function submit(e) {
    e.preventDefault();
    if (submitting) return;
    const now = Date.now();
    // Bot checks fail silently as a generic success, so a bot gets no
    // signal. The server enforces the same checks in the Edge
    // Function; these client checks are the first line of defence.
    if (
      isHoneypotFilled(honeypot) ||
      isTooFastSubmit(renderedAtRef.current, now) ||
      isThrottled(lastCompletedRef.current, now)
    ) {
      setMsg(SUBMIT_SUCCESS_MESSAGE);
      clearForm();
      return;
    }
    const checked = validateSubmission({ name, url, category, notes });
    if (!checked.ok) {
      // Show the first clear error and keep every form value so the
      // user can fix it.
      setMsg(Object.values(checked.errors)[0]);
      return;
    }
    // The payload sent to the Edge Function carries only name, url,
    // category, notes. It never sends created_at, status, or reason:
    // the database defaults status to 'pending' and created_at to
    // now(), and the Edge Function strips privileged keys too.
    // (submitToolViaEdgeFunction builds that payload from the
    // validated values.)
    setSubmitting(true);
    try {
      // The only submission path is the submit-tool Edge Function.
      // There is no direct database insert and no localStorage
      // fallback. On any failure the form keeps every value so the
      // user can correct it and retry without retyping.
      const res = await submitToolViaEdgeFunction(checked.values, {
        honeypot,
        renderedAt: new Date(renderedAtRef.current).toISOString(),
        turnstileToken,
      });
      if (!res.ok) {
        setMsg(res.error || GENERIC_FORM_ERROR_MESSAGE);
        return;
      }
      setMsg(SUBMIT_SUCCESS_MESSAGE);
      lastCompletedRef.current = Date.now();
      clearForm();
    } finally {
      setTurnstileReset((n) => n + 1);
      setSubmitting(false);
    }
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
            maxLength={MAX_NAME_LENGTH}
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
            maxLength={MAX_URL_LENGTH}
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
            maxLength={MAX_NOTES_LENGTH}
          />
        </div>
        {/* Honeypot: hidden from real users; bots that fill it are
            rejected silently as a generic success. */}
        <div aria-hidden="true" style={{ position: "absolute", left: "-9999px" }}>
          <label htmlFor="tool-website">Website</label>
          <input
            id="tool-website"
            type="text"
            value={honeypot}
            onChange={(e) => setHoneypot(e.target.value)}
            tabIndex={-1}
            autoComplete="off"
          />
        </div>
        <TurnstileWidget action="submit-tool" onToken={setTurnstileToken} resetKey={turnstileReset} />
        <button className="btn" type="submit" disabled={submitting || !turnstileToken}>
          Submit for verification
        </button>
      </form>
      {msg && <p role="status">{msg}</p>}
      <p className="note">
        Suggestions are stored centrally for review.
      </p>
    </>
  );
}
