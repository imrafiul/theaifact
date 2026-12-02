"use client";

import { useState } from "react";
import { saveSignup, validEmail } from "../lib/newsletter";

export default function NewsletterBox({ source }) {
  const [email, setEmail] = useState("");
  const [msg, setMsg] = useState("");

  async function submit(e) {
    e.preventDefault();
    if (!validEmail(email.trim().toLowerCase())) {
      setMsg("Please enter a valid email address.");
      return;
    }
    const res = await saveSignup(email, source);
    if (res.reason === "duplicate") {
      setMsg("You are already on the list.");
    } else if (res.ok) {
      setMsg("You are on the list. Thanks for signing up.");
      setEmail("");
    } else {
      setMsg("Something went wrong. Please try again.");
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
          required
        />
        <button className="btn" type="submit">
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
