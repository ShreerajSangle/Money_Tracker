"use client";

import { Moon, Sun } from "lucide-react";
import type { FormEvent } from "react";
import { toggleTheme } from "@/app/actions/theme";

/** Shows the other colours at once, opening in a circle from the button. The form then remembers the choice. */
function reveal(e: FormEvent<HTMLFormElement>) {
  const root = document.documentElement, box = ((e.nativeEvent as SubmitEvent).submitter ?? e.currentTarget).getBoundingClientRect();
  const change = () => { root.dataset.theme = root.dataset.theme === "dark" ? "light" : "dark"; };
  if (!document.startViewTransition || root.dataset.motion === "still" || matchMedia("(prefers-reduced-motion: reduce)").matches) return change();
  const x = box.left + box.width / 2, y = box.top + box.height / 2, far = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  root.dataset.reveal = "";
  const turn = document.startViewTransition(change);
  turn.ready.then(() => root.animate({ clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${far}px at ${x}px ${y}px)`] }, { duration: 520, easing: "cubic-bezier(0.4, 0, 0.2, 1)", pseudoElement: "::view-transition-new(root)" })).catch(() => {});
  turn.finished.finally(() => { delete root.dataset.reveal; }).catch(() => {});
}

export function ThemeForm({ dark, className, words, formClass }: { dark: boolean; className: string; words?: string; formClass?: string }) {
  return (
    <form action={toggleTheme} onSubmit={reveal} className={formClass}>
      <button className={className} aria-label={words ? undefined : dark ? "Use light colours" : "Use dark colours"}>{words ?? (dark ? <Sun aria-hidden size={20} /> : <Moon aria-hidden size={20} />)}</button>
    </form>
  );
}
