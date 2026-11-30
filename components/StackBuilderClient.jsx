"use client";

import { useMemo, useState } from "react";
import { READY_STACKS } from "../lib/derived";
import { lastChecked } from "../lib/data";
import NewsletterBox from "./NewsletterBox";

function emptySlot(n) {
  return { role: `Slot ${n}`, slug: "" };
}

export default function StackBuilderClient({ tools }) {
  const [goal, setGoal] = useState("Blogger stack");
  const [slots, setSlots] = useState(
    READY_STACKS[0].slots.map((s) => ({ ...s }))
  );
  const [copied, setCopied] = useState("");

  const bySlug = useMemo(() => {
    const m = {};
    tools.forEach((t) => (m[t.slug] = t));
    return m;
  }, [tools]);

  const members = slots.map((s) => (s.slug ? bySlug[s.slug] : null));

  const paidMembers = members.filter((t) => t && !t.hasFree);
  const blockedMembers = members.filter(
    (t) => t && t.commStatus === "no"
  );
  const allFree = members.length > 0 && members.every((t) => t && t.hasFree);

  const totalLine = useMemo(() => {
    if (members.length === 0) return "Add tools to your stack.";
    if (allFree) return "Total: $0 a month. Every tool in this stack has a free plan.";
    return (
      "Total: not $0. Paid members: " +
      paidMembers.map((t) => `${t.name} (${t.paidLabel})`).join(", ") +
      ". Free members cost $0."
    );
  }, [allFree, paidMembers, members.length]);

  function loadStack(stack) {
    setGoal(stack.name);
    setSlots(stack.slots.map((s) => ({ ...s })));
    setCopied("");
  }

  function updateSlot(i, patch) {
    setSlots(slots.map((s, idx) => (idx === i ? { ...s, ...patch } : s)));
  }

  function removeSlot(i) {
    setSlots(slots.filter((_, idx) => idx !== i));
  }

  function addSlot() {
    setSlots([...slots, emptySlot(slots.length + 1)]);
  }

  function stackText() {
    const lines = [`${goal} (The AI Fact)`, ""];
    slots.forEach((s, i) => {
      const t = s.slug ? bySlug[s.slug] : null;
      if (!t) {
        lines.push(`${s.role}: (empty)`);
      } else {
        lines.push(
          `${s.role}: ${t.name} - Free: ${t.freeShort}. First paid: ${t.paidLabel}.`
        );
      }
    });
    lines.push("", totalLine);
    lines.push(`Facts checked ${lastChecked}. Verify prices on official pages.`);
    return lines.join("\n");
  }

  async function copy() {
    const text = stackText();
    try {
      await navigator.clipboard.writeText(text);
      setCopied("Copied.");
    } catch {
      setCopied("Copy did not work in this browser. Select the text below instead.");
    }
  }

  return (
    <>
      <h1>$0 Stack Builder</h1>
      <p>
        Build a stack of AI tools for your goal. The total says $0 only when
        every tool in the stack has a free plan. Paid tools are named with
        their real prices, never counted as $0.
      </p>

      <h2>Start from a ready stack</h2>
      <div className="chips">
        {READY_STACKS.map((s) => (
          <button key={s.id} onClick={() => loadStack(s)}>
            {s.name}
          </button>
        ))}
      </div>
      <p className="muted">
        {READY_STACKS.find((s) => s.name === goal)?.goal || ""}
      </p>

      <div className="form-field">
        <label htmlFor="stack-name">Stack name</label>
        <input
          id="stack-name"
          value={goal}
          onChange={(e) => setGoal(e.target.value)}
        />
      </div>

      <h2>Your stack</h2>
      {slots.map((slot, i) => {
        const t = slot.slug ? bySlug[slot.slug] : null;
        return (
          <div className="stack-slot" key={i}>
            <input
              aria-label="Role name"
              value={slot.role}
              onChange={(e) => updateSlot(i, { role: e.target.value })}
            />
            <select
              aria-label="Tool"
              value={slot.slug}
              onChange={(e) => updateSlot(i, { slug: e.target.value })}
            >
              <option value="">Pick a tool</option>
              {tools.map((tool) => (
                <option key={tool.slug} value={tool.slug}>
                  {tool.name} ({tool.hasFree ? "free" : "no free plan"})
                </option>
              ))}
            </select>
            <button
              className="btn secondary"
              onClick={() => removeSlot(i)}
            >
              Remove
            </button>
            {t && (
              <p className="muted">
                Free: {t.freeShort}. First paid: {t.paidLabel}. Commercial
                use on free: {t.commLabel}
              </p>
            )}
          </div>
        );
      })}
      <button className="btn secondary" onClick={addSlot}>
        Add a slot
      </button>

      <h2>Summary</h2>
      <p>
        <strong>{totalLine}</strong>
      </p>
      {blockedMembers.length > 0 && (
        <div className="warning">
          <strong>Watch out:</strong>{" "}
          {blockedMembers.map((t) => t.name).join(", ")} ban commercial use
          on the free plan. Do not sell work made with their free plans.
        </div>
      )}

      <h2>Copy your stack</h2>
      <pre className="copy-box">{stackText()}</pre>
      <button className="btn" onClick={copy}>
        Copy stack as plain text
      </button>
      {copied && <p role="status">{copied}</p>}

      <NewsletterBox source="stack-builder" />
    </>
  );
}
