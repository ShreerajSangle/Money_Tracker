"use client";

import { ArrowRight } from "lucide-react";
import { useState } from "react";
import { moveToGoal } from "@/app/actions/money";
import { amountText } from "@/lib/money/format";
import { ActionForm } from "./action-form";
import { useMoney } from "./currency";
import { icons } from "./icons";
import type { IconName } from "./icon-names";

/** The photo a person chose for a goal, or its icon on its own colour. The name is always beside it. */
export function GoalPicture({ goal, className = "", size = 34, clip = 0 }: { goal: { icon: string; color: string; picture: string | null }; className?: string; size?: number; clip?: number }) {
  const Icon = icons[goal.icon as IconName] ?? icons.target, tint = `var(--${goal.color})`;
  return (
    <span aria-hidden className={`relative grid shrink-0 place-items-center overflow-hidden ${className}`} style={{ color: tint, background: `color-mix(in oklab, ${tint} 22%, var(--raised))`, clipPath: clip ? `inset(${clip}% 0 0 0)` : undefined }}>
      <Icon size={size} strokeWidth={1.7} />
      {/* eslint-disable-next-line @next/next/no-img-element -- private, so it must not pass through the shared image cache */}
      {goal.picture && <img src={goal.picture} alt="" loading="lazy" className="absolute inset-0 size-full object-cover" />}
    </span>
  );
}

/** The same picture, coloured in from the bottom as the money comes together. */
export function GoalReveal({ goal, percent, className = "" }: { goal: { icon: string; color: string; picture: string | null }; percent: number; className?: string }) {
  return (
    <div aria-hidden className={`relative overflow-hidden rounded-2xl bg-well ${className}`}>
      <GoalPicture goal={goal} size={56} className="size-full opacity-35 grayscale" />
      <GoalPicture goal={goal} size={56} className="!absolute inset-0 size-full" clip={100 - percent} />
      <span className="absolute inset-x-0 border-t-2 border-dashed border-raised" style={{ bottom: `${percent}%` }} />
    </div>
  );
}

/** Puts a little into a goal. The amount floats up from the button as it lands. */
export function AddToGoal({ id, name, cents, className = "button button-quiet w-full px-3", words, label }: { id: string; name: string; cents: number; className?: string; words?: string; label?: string }) {
  const { money } = useMoney(), [landed, setLanded] = useState(0);
  return (
    <div className="relative">
      {landed > 0 && <span key={landed} aria-hidden className="floated left-1/2 font-semibold">+{money(cents)}</span>}
      <ActionForm action={async (before, form) => { const after = await moveToGoal(before, form); if (after.done) setLanded((n) => n + 1); return after; }}
        hidden={{ id, amount: amountText(cents) }} className="grid gap-1" buttonClass={className} buttonLabel={label ?? `Save ${money(cents)} for ${name}`} submit={<>{words ?? "Add"} {money(cents)}<ArrowRight aria-hidden size={16} /></>} />
    </div>
  );
}
