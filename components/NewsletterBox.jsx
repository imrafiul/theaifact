"use client";

import { useRef, useState } from "react";
import TurnstileWidget from "./TurnstileWidget";
import { saveSignup } from "../lib/newsletter";
import {
  MAX_EMAIL_LENGTH,
  NEWSLETTER_SUCCESS_MESSAGE,
  isHoneypotFilled,
  isThrottled,
  isTooFastSubmit,
  validateNewsletterEmail,
} from "../lib/public-forms";

export default function NewsletterBox({ source }) {
  const [email, setEmail] = useState("");
  const [turnstileToken, setTurnstileToken] = useState("");
  const [turnstileReset, setTurnstileReset] = useState(0);
  const [msg, setMsg] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [honeypot, setHoneypot] = useState("");
  const renderedAtRef = useRef(0);
  const lastCompletedRef = useRef(0);
  if (renderedAtRef.current === 0) renderedAtRef.current = Date.now();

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
      setMsg(NEWSLETTER_SUCCESS_MESSAGE);
      setEmail("");
      return;
    }
    const checked = validateNewsletterEmail(email);
    if (!checked.ok) {
      setMsg(checked.error);
      return;
    }
    setSubmitting(true);
    try {
      // The only submission path is the newsletter-signup Edge
      // Function (see lib/newsletter.js). There is no direct database
      // insert and no localStorage fallback. On failure the typed
      // address is kept so the user can correct it and retry.
      const res = await saveSignup(checked.email, source, {
        honeypot,
        renderedAt: new Date(renderedAtRef.current).toISOString(),
        turnstileToken,
      });
      if (res.ok) {
        // The same message for a new signup and for a repeat signup,
        // so a caller cannot enumerate subscribers.
        setMsg(NEWSLETTER_SUCCESS_MESSAGE);
        setEmail("");
        lastCompletedRef.current = Date.now();
      } else {
        setMsg(res.error || "Something went wrong. Please try again.");
      }
    } finally {
      setTurnstileReset((n) => n + 1);
      setSubmitting(false);
    }
  }

  return (
    <section className="newsletter">
      <h2>Get the weekly free-tools digest</h2>
      <p>
        One email a week: new verified free AI tools, price changes, and
        free-plan catches. No emails are sent yet. We will start sending once
        an email service is connected.
      </p>
      <form onSubmit={submit}>
        <input
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="you@example.com"
          aria-label="Email address"
          maxLength={MAX_EMAIL_LENGTH}
          required
        />
        {/* Honeypot: hidden from real users; bots that fill it are
            rejected silently as a generic success. */}
        <div aria-hidden="true" style={{ position: "absolute", left: "-9999px" }}>
          <label htmlFor="newsletter-website">Website</label>
          <input
            id="newsletter-website"
            type="text"
            value={honeypot}
            onChange={(e) => setHoneypot(e.target.value)}
            tabIndex={-1}
            autoComplete="off"
          />
        </div>
        <TurnstileWidget action="newsletter-signup" onToken={setTurnstileToken} resetKey={turnstileReset} />
        <button className="btn" type="submit" disabled={submitting || !turnstileToken}>
          Sign up
        </button>
      </form>
      {msg && <p role="status">{msg}</p>}
      <p className="note">
        Your address is stored for the digest only and never shown publicly.
      </p>
    </section>
  );
}
