"use client";

import { useMemo, useState } from "react";
import { scoreTool } from "../lib/derived";
import { lastChecked } from "../lib/data";
import NewsletterBox from "./NewsletterBox";

const Q1 = [
  { id: "Chat & Writing", label: "Write and edit text" },
  { id: "Image & Design", label: "Make images and designs" },
  { id: "Video & Audio", label: "Make videos, voice, or music" },
  { id: "Developer Tools", label: "Write code or build apps" },
  { id: "Research", label: "Research papers and topics" },
  { id: "Meetings & Transcription", label: "Meetings and transcripts" },
  { id: "Marketing & SEO", label: "Marketing and SEO" },
  { id: "Automation & Agents", label: "Automate work with agents" },
  { id: "Presentations", label: "Make presentations" },
  { id: "Productivity", label: "Get organized and plan work" },
  { id: "Translation", label: "Translate text" },
  { id: "Developer APIs", label: "Build with AI APIs" },
];

const Q2 = [
  { id: "sell", label: "Yes, I will sell or monetise what I make" },
  { id: "personal", label: "No, personal use only" },
];

const Q3 = [
  { id: "free", label: "$0 only, I will not pay" },
  { id: "cheap", label: "Up to $20 a month is fine" },
  { id: "any", label: "Any budget, best tool wins" },
];

const QUIZ_FAQS = [
  {
    q: "How does the quiz pick tools?",
    a: "It filters the verified directory by your answers, then ranks by free plan, commercial use on free, and first paid price. No tool is suggested that breaks your hard limits.",
  },
  {
    q: "What does $0 only mean here?",
    a: "Only tools with a real free plan are shown. Tools with no free plan never appear for a $0-only answer.",
  },
  {
    q: "What if I will sell what I make?",
    a: "Tools whose free plan bans commercial use are removed from your results, so your matches are safe to monetise on free.",
  },
  {
    q: "Are the prices in the results current?",
    a: `Facts were checked ${lastChecked} against official pricing pages. Verify on the official page before you pay.`,
  },
  {
    q: "Can I take the quiz again for a different job?",
    a: "Yes. Start over below and pick a different first answer.",
  },
];

export default function QuizClient({ tools }) {
  const [step, setStep] = useState(0);
  const [q1, setQ1] = useState("");
  const [q2, setQ2] = useState("");
  const [q3, setQ3] = useState("");
  const [copied, setCopied] = useState("");

  const results = useMemo(() => {
    if (step < 3) return null;
    let pool = tools.filter((t) => t.category === q1);
    if (q3 === "free") pool = pool.filter((t) => t.hasFree);
    if (q2 === "sell")
      pool = pool.filter((t) => t.commStatus !== "no");
    if (q3 === "cheap")
      pool = pool.filter((t) => t.hasFree || (t.paidNum > 0 && t.paidNum <= 20));
    const ranked = [...pool].sort(
      (a, b) => scoreTool(b) - scoreTool(a) || a.name.localeCompare(b.name)
    );
    return ranked.slice(0, 3);
  }, [step, tools, q1, q2, q3]);

  function reset() {
    setStep(0);
    setQ1("");
    setQ2("");
    setQ3("");
    setCopied("");
  }

  function resultText() {
    if (!results || results.length === 0) return "";
    const lines = ["My Tool Finder result (The AI Fact)", ""];
    results.forEach((t, i) => {
      lines.push(
        `${i === 0 ? "Best match" : `Runner-up ${i}`}: ${t.name} - Free: ${t.freeShort}. First paid: ${t.paidLabel}. Commercial use on free: ${t.commLabel}.`
      );
    });
    lines.push("", `Facts checked ${lastChecked}. Verify prices on official pages.`);
    return lines.join("\n");
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(resultText());
      setCopied("Copied.");
    } catch {
      setCopied("Copy did not work in this browser. Select the text below instead.");
    }
  }

  return (
    <>
      <h1>Tool Finder Quiz</h1>
      <p>
        Answer 3 questions. Your answers are hard limits: $0-only never
        returns a tool with no free plan, and selling never returns a tool
        whose free plan bans commercial use.
      </p>

      {step === 0 && (
        <div className="quiz-q">
          <h2>1. What do you want to do?</h2>
          {Q1.map((o) => (
            <button
              key={o.id}
              onClick={() => {
                setQ1(o.id);
                setStep(1);
              }}
            >
              {o.label}
            </button>
          ))}
        </div>
      )}

      {step === 1 && (
        <div className="quiz-q">
          <h2>2. Will you sell or monetise what you make?</h2>
          {Q2.map((o) => (
            <button
              key={o.id}
              onClick={() => {
                setQ2(o.id);
                setStep(2);
              }}
            >
              {o.label}
            </button>
          ))}
          <button className="btn secondary" onClick={() => setStep(0)}>
            Back
          </button>
        </div>
      )}

      {step === 2 && (
        <div className="quiz-q">
          <h2>3. What is your budget?</h2>
          {Q3.map((o) => (
            <button
              key={o.id}
              onClick={() => {
                setQ3(o.id);
                setStep(3);
              }}
            >
              {o.label}
            </button>
          ))}
          <button className="btn secondary" onClick={() => setStep(1)}>
            Back
          </button>
        </div>
      )}

      {step === 3 && results && (
        <>
          <h2>Your matches</h2>
          {results.length === 0 && (
            <p>
              No tool matches all three answers. Try a different budget or
              job. <button className="btn secondary" onClick={reset}>Start over</button>
            </p>
          )}
          {results.map((t, i) => (
            <article className="card" key={t.slug}>
              <h3>
                {i === 0 ? "Best match: " : `Runner-up ${i}: `}
                <a href={`/${t.slug}-review/`}>{t.name}</a>
              </h3>
              <p>
                <strong>Why it fits:</strong> {t.bestFor}. Free:{" "}
                {t.freeShort}. First paid: {t.paidLabel}.
              </p>
              <p>
                <strong>Watch out:</strong> {t.catchText}
              </p>
              <p>
                <strong>Commercial use on free:</strong> {t.commLabel}
              </p>
              <a className="btn" href={`/${t.slug}-review/`}>
                Full facts
              </a>
            </article>
          ))}
          {results.length > 0 && (
            <>
              <h2>Copy your result</h2>
              <pre className="copy-box">{resultText()}</pre>
              <button className="btn" onClick={copy}>
                Copy result
              </button>
              {copied && <p role="status">{copied}</p>}
              <p>
                <button className="btn secondary" onClick={reset}>
                  Start over
                </button>
              </p>
            </>
          )}
          <NewsletterBox source="quiz" />
        </>
      )}

      <section className="faq">
        <h2>FAQs</h2>
        {QUIZ_FAQS.map((f, i) => (
          <details key={i}>
            <summary>{f.q}</summary>
            <p>{f.a}</p>
          </details>
        ))}
      </section>
    </>
  );
}
