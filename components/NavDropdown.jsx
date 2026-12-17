"use client";

import { useEffect, useId, useRef, useState } from "react";

// Header disclosure dropdown (Discover / Decide).
//
// Behaviour:
// - Hover opens the menu. The CSS hover bridge in globals.css
//   (.nav-menu::before) fills the visual gap between the button and the
//   menu, and a short close delay covers diagonal mouse movement, so the
//   menu no longer disappears while the pointer travels down to it.
// - Click pins the menu open (touch and mouse); clicking again closes it.
// - Keyboard: focusing the button opens the menu and Tab moves into the
//   links. Enter/Space toggles, ArrowDown/ArrowUp move between links,
//   Escape closes and returns focus to the button, and tabbing away
//   closes the menu.
// - Clicking outside closes a pinned menu.
export default function NavDropdown({ label, items }) {
  const [open, setOpen] = useState(false);
  const [pinned, setPinned] = useState(false);
  const rootRef = useRef(null);
  const buttonRef = useRef(null);
  const closeTimerRef = useRef(null);
  const hoverRef = useRef(false);
  const focusWithinRef = useRef(false);
  const suppressFocusOpenRef = useRef(false);
  const menuId = useId();

  function cancelScheduledClose() {
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }

  function scheduleClose() {
    cancelScheduledClose();
    closeTimerRef.current = setTimeout(() => {
      if (!hoverRef.current && !focusWithinRef.current) {
        setOpen(false);
      }
    }, 300);
  }

  function closeAndUnpin() {
    cancelScheduledClose();
    setPinned(false);
    setOpen(false);
  }

  useEffect(() => {
    if (!open) return undefined;
    function onPointerDown(event) {
      if (rootRef.current && !rootRef.current.contains(event.target)) {
        closeAndUnpin();
      }
    }
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  useEffect(() => cancelScheduledClose, []);

  function handleMouseEnter() {
    hoverRef.current = true;
    cancelScheduledClose();
    setOpen(true);
  }

  function handleMouseLeave() {
    hoverRef.current = false;
    if (!pinned && !focusWithinRef.current) {
      scheduleClose();
    }
  }

  function handleFocus() {
    focusWithinRef.current = true;
    cancelScheduledClose();
    if (suppressFocusOpenRef.current) {
      // Focus is returning to the button after Escape; stay closed.
      suppressFocusOpenRef.current = false;
      return;
    }
    setOpen(true);
  }

  function handleBlur(event) {
    if (rootRef.current && rootRef.current.contains(event.relatedTarget)) {
      return;
    }
    focusWithinRef.current = false;
    if (!hoverRef.current) {
      closeAndUnpin();
    }
  }

  function handleButtonClick(event) {
    cancelScheduledClose();
    if (pinned) {
      closeAndUnpin();
    } else if (event.detail === 0 && open) {
      // Keyboard Enter/Space on a focus-opened menu toggles it closed.
      setOpen(false);
    } else {
      // Mouse/touch click pins the hover-opened menu so it stays put.
      setPinned(true);
      setOpen(true);
    }
  }

  function focusLink(index) {
    const links = rootRef.current?.querySelectorAll(".nav-menu a");
    if (!links || links.length === 0) return;
    const target = links[(index + links.length) % links.length];
    target.focus();
  }

  function handleKeyDown(event) {
    if (event.key === "Escape" && open) {
      event.preventDefault();
      closeAndUnpin();
      suppressFocusOpenRef.current = true;
      buttonRef.current?.focus();
      return;
    }
    const links = Array.from(
      rootRef.current?.querySelectorAll(".nav-menu a") || []
    );
    const currentIndex = links.indexOf(document.activeElement);
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setOpen(true);
      // Wait for the menu to render before moving focus into it.
      setTimeout(() => focusLink(currentIndex + 1), 0);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setOpen(true);
      setTimeout(
        () =>
          currentIndex <= 0
            ? buttonRef.current?.focus()
            : focusLink(currentIndex - 1),
        0
      );
    } else if (event.key === "Home" && currentIndex >= 0) {
      event.preventDefault();
      focusLink(0);
    } else if (event.key === "End" && currentIndex >= 0) {
      event.preventDefault();
      focusLink(links.length - 1);
    }
  }

  return (
    <div
      className={open ? "nav-drop open" : "nav-drop"}
      ref={rootRef}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      onFocus={handleFocus}
      onBlur={handleBlur}
      onKeyDown={handleKeyDown}
    >
      <button
        type="button"
        ref={buttonRef}
        aria-haspopup="true"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={handleButtonClick}
      >
        {label}
      </button>
      <div className="nav-menu" id={menuId}>
        {items.map((item) => (
          <a key={item.href} href={item.href} onClick={closeAndUnpin}>
            {item.label}
          </a>
        ))}
      </div>
    </div>
  );
}
