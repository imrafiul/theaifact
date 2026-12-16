"use client";

import { useEffect, useRef, useState } from "react";
import { SUPABASE_URL } from "../lib/supabase";

// Static landing page for email links. The Supabase gateway serves
// Edge Function HTML as text/plain, so confirmation and unsubscribe
// links point here instead; this component calls the function with
// fetch and shows the result.
export default function EmailTokenAction({ functionName, workingText }) {
  const [state, setState] = useState({ phase: "working" });
  const startedRef = useRef(false);

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    const token = new URLSearchParams(window.location.search).get("token") ?? "";
    // Strip the secret token from the address bar and history as soon as
    // it has been read, so it cannot leak into analytics pageviews,
    // screenshots or shared links. The GA4 tag in app/layout.jsx also
    // sends a sanitized page_location on these pages.
    if (window.location.search) {
      window.history.replaceState(null, "", window.location.pathname);
    }
    if (!/^[0-9a-f]{64}$/.test(token)) {
      setState({
        phase: "done",
        ok: false,
        title: "Link not valid",
        message: "This link is not valid. Please sign up again on the website.",
      });
      return;
    }
    fetch(`${SUPABASE_URL}/functions/v1/${functionName}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ token }),
    })
      .then(async (res) => {
        const data = await res.json().catch(() => null);
        if (!data || typeof data.title !== "string") throw new Error("bad response");
        setState({ phase: "done", ok: data.ok === true, title: data.title, message: data.message });
      })
      .catch(() => {
        setState({
          phase: "done",
          ok: false,
          title: "Something went wrong",
          message: "We could not reach the server. Please open the link from your email again in a few minutes.",
        });
      });
  }, [functionName]);

  if (state.phase === "working") {
    return (
      <section className="hero">
        <h1>{workingText}</h1>
        <p>Please wait a moment.</p>
      </section>
    );
  }
  return (
    <section className="hero">
      <h1>{state.title}</h1>
      <p>{state.message}</p>
      <p>
        <a className="btn" href="/" style={{ display: "inline-block", textDecoration: "none" }}>
          Back to The AI Fact
        </a>
      </p>
    </section>
  );
}
