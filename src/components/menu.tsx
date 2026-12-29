"use client";

import { Menu as MenuIcon, Moon, Plus, ShieldCheck, Sun, User, type LucideIcon } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { toggleTheme } from "@/app/actions/theme";
import { Sheet } from "./action-form";
import type { Photos } from "./add-files";
import { AddAny, type Account, type AddDetails } from "./money-fields";
import { isHere, places, plans } from "./places";
import { Coin } from "./water";

const extra = "small flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-2xl text-soft hover:text-ink active:bg-well aria-[current=page]:bg-raised aria-[current=page]:text-ink";
const onPhoneBar: readonly string[] = ["/", "/spending", "/budgets"];
const slot = "small group relative flex min-h-14 w-full flex-col items-center justify-center gap-1 rounded-2xl px-1 font-medium transition-colors duration-150 active:bg-well max-[20rem]:px-0 max-[20rem]:text-[0.625rem] md:min-h-16";

function Place({ href, label, icon: Icon, here }: { href: string; label: string; icon: LucideIcon; here: boolean }) {
  const still = useReducedMotion();
  return (
    <>
      {here && (
        <motion.span layoutId="here" aria-hidden className="absolute inset-0 rounded-2xl bg-raised"
          transition={still ? { duration: 0 } : { type: "spring", bounce: 0, duration: 0.35 }} />
      )}
      <Link href={href} aria-current={here ? "page" : undefined} className={`${slot} ${here ? "text-ink" : "text-soft hover:text-ink"}`}>
        <Icon aria-hidden size={21} strokeWidth={1.9} className="transition-transform duration-200 ease-out motion-safe:group-hover:-translate-y-0.5" />{label}
      </Link>
    </>
  );
}

export function Menu({ owner, dark, add }: { owner: boolean; dark: boolean; add: (AddDetails & { savings: Account[]; photos: Photos }) | null }) {
  const path = usePathname();
  const elsewhere = [...plans, ...places.filter((p) => !onPhoneBar.includes(p.href) && p.href !== "/bills"), { href: "/account", label: "Account", icon: User }, ...(owner ? [{ href: "/admin", label: "Admin", icon: ShieldCheck }] : [])];
  const inMenu = elsewhere.some((p) => p.href === path);
  const addButton = (className: string, size: number, text?: string) => (add
    ? <Sheet title="Add" label="Add spending, salary, a transfer or files" className={`cursor-pointer bg-solid text-on-solid transition-transform duration-200 ease-out motion-safe:hover:scale-[1.04] motion-safe:active:scale-95 ${className}`} trigger={<><Plus aria-hidden size={size} />{text}</>}><AddAny {...add} /></Sheet>
    : <Link href="/start" aria-label="Set up" className={`bg-solid text-on-solid ${className}`}><Plus aria-hidden size={size} />{text}</Link>);

  return (
    <nav aria-label="Main" className="glass fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-20 rounded-[1.75rem] p-1.5 md:inset-x-auto md:inset-y-5 md:left-5 md:flex md:w-28 md:flex-col md:justify-between md:overflow-y-auto md:p-2">
      <Link href="/" aria-label="Money tracker, overview" className="mx-auto mt-2 hidden min-h-11 min-w-11 place-items-center rounded-full transition-transform duration-200 ease-out motion-safe:hover:scale-105 motion-safe:active:scale-95 md:grid"><Coin size={40} /></Link>
      <div className="hidden md:block">{addButton("small mt-1 flex min-h-12 w-full items-center justify-center gap-1.5 rounded-2xl font-semibold", 18, "Add")}</div>
      <ul className="hidden gap-1 md:grid">
        {places.map((p) => <li key={p.href} className="relative"><Place {...p} here={isHere(p.href, path)} /></li>)}
      </ul>
      <div className="hidden justify-center md:flex">
        <Link href="/account" aria-label="Account" aria-current={path === "/account" ? "page" : undefined} className={extra}><User aria-hidden size={20} /></Link>
        {owner && <Link href="/admin" aria-label="Admin" aria-current={path === "/admin" ? "page" : undefined} className={extra}><ShieldCheck aria-hidden size={20} /></Link>}
      </div>
      <form action={toggleTheme} className="hidden justify-center md:flex">
        <button className={extra} aria-label={dark ? "Use light colours" : "Use dark colours"}>{dark ? <Sun aria-hidden size={20} /> : <Moon aria-hidden size={20} />}</button>
      </form>

      {/* On a phone: the three used most, everything else under Menu, and Add in the middle. */}
      <ul className="grid grid-cols-5 items-center md:hidden">
        {places.slice(0, 2).map((p) => <li key={p.href} className="relative"><Place {...p} here={path === p.href} /></li>)}
        <li className="grid place-items-center">
          {addButton("grid size-14 place-items-center rounded-full", 26)}
        </li>
        <li className="relative"><Place {...places[2]} here={path === places[2].href} /></li>
        <li key={path}>
          <Sheet title="Menu" className={`${slot} cursor-pointer ${inMenu ? "bg-raised text-ink" : "text-soft"}`} trigger={<><MenuIcon aria-hidden size={21} />Menu</>}>
            <ul className="grid gap-1">
              {elsewhere.map(({ href, label, icon: Icon }) => (
                <li key={href}><Link href={href} aria-current={path === href ? "page" : undefined} className="flex min-h-12 items-center gap-3 rounded-2xl px-3 font-medium active:bg-well aria-[current=page]:bg-well"><Icon aria-hidden size={20} />{label}</Link></li>
              ))}
            </ul>
          </Sheet>
        </li>
      </ul>
    </nav>
  );
}
