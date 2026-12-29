"use client";

import { Check } from "lucide-react";
import { useEffect, useState } from "react";

type Said = { text: string; key: number };
let tell: ((said: Said) => void) | null = null;

/** Says that something worked. It outlives the window or row it came from, which are often gone by then. */
export const toast = (text: string) => tell?.({ text, key: Date.now() });

/** Once per page. The region is always there, so a screen reader notices when it fills. */
export function Toasts() {
  const [said, setSaid] = useState<Said | null>(null);
  useEffect(() => { tell = setSaid; return () => { tell = null; }; }, []);
  useEffect(() => {
    if (!said) return;
    const timer = setTimeout(() => setSaid(null), 6000);
    return () => clearTimeout(timer);
  }, [said]);
  return (
    <div role="status" className="toasts">
      {said && <p key={said.key} className="toast"><Check aria-hidden size={18} strokeWidth={2.4} className="shrink-0" />{said.text}</p>}
    </div>
  );
}
