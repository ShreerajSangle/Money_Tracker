"use client";

import { useEffect } from "react";
import { IDLE_SECONDS } from "@/lib/session-rules";

/** Hides the page after 15 idle minutes. The server applies its own limit as well. */
export function IdleLock() {
  useEffect(() => {
    let last = Date.now();
    const touch = () => { last = Date.now(); };
    const check = () => {
      if (Date.now() - last >= IDLE_SECONDS * 1000) {
        window.location.replace(`/verify?next=${encodeURIComponent(window.location.pathname)}`);
      }
    };
    const timer = setInterval(check, 15_000);
    window.addEventListener("pointerdown", touch);
    window.addEventListener("keydown", touch);
    document.addEventListener("visibilitychange", check);
    return () => {
      clearInterval(timer);
      window.removeEventListener("pointerdown", touch);
      window.removeEventListener("keydown", touch);
      document.removeEventListener("visibilitychange", check);
    };
  }, []);
  return null;
}
