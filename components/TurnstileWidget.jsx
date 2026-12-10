"use client";
import { useEffect, useRef } from "react";

// Turnstile widget lifecycle: single script load, reset after every
// attempted submission (resetKey change), expiry and error clear the
// token, unmount removes the widget.
let scriptPromise = null;
function loadScript() {
  if (window.turnstile) return Promise.resolve();
  if (!scriptPromise) {
    scriptPromise = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
      script.async = true;
      script.onload = resolve;
      script.onerror = reject;
      document.head.appendChild(script);
    });
  }
  return scriptPromise;
}

export default function TurnstileWidget({ action, onToken, resetKey = 0 }) {
  const ref = useRef(null);
  const widgetId = useRef(null);
  useEffect(() => {
    let cancelled = false;
    const siteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
    if (!siteKey) return;
    loadScript().then(() => {
      if (cancelled || !ref.current || !window.turnstile) return;
      if (widgetId.current === null) {
        widgetId.current = window.turnstile.render(ref.current, {
          sitekey: siteKey,
          action,
          size: "flexible",
          callback: onToken,
          "expired-callback": () => onToken(""),
          "error-callback": () => onToken(""),
        });
      } else if (resetKey > 0) {
        onToken("");
        window.turnstile.reset(widgetId.current);
      }
    }).catch(() => onToken(""));
    return () => { cancelled = true; };
  }, [action, onToken, resetKey]);
  useEffect(() => () => {
    if (widgetId.current !== null && window.turnstile) {
      window.turnstile.remove(widgetId.current);
      widgetId.current = null;
    }
  }, []);
  return <div ref={ref} aria-label="Verification check" />;
}
