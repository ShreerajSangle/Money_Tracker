"use client";

import { Ellipsis, Moon, Plus, ShieldCheck, Sun, User, type LucideIcon } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { toggleTheme } from "@/app/actions/theme";
import { Sheet } from "./action-form";
import type { Photos } from "./add-files";
import { AddAny, type Account, type AddDetails } from "./money-fields";
import { places } from "./places";
import { Coin } from "./water";

const extra = "small flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-2xl text-soft hover:text-ink active:bg-well aria-[current=page]:bg-raised aria-[current=page]:text-ink";
const onPhoneBar: readonly string[] = ["/", "/spending", "/budgets"];
const slot = "small relative flex min-h-14 w-full flex-col items-center justify-center gap-1 rounded-2xl px-1 font-medium active:bg-well max-[20rem]:px-0 max-[20rem]:text-[0.625rem] md:min-h-16";

function Place({ href, label, icon: Icon, here }: { href: string; label: string; icon: LucideIcon; here: boolean }) {
  const still = useReducedMotion();
  return (
    <>
      {here && (
        <motion.span layoutId="here" aria-hidden className="absolute inset-0 rounded-2xl bg-raised"
          transition={still ? { duration: 0 } : { type: "spring", bounce: 0, duration: 0.35 }} />
      )}
      <Link href={href} aria-current={here ? "page" : undefined} className={`${slot} ${here ? "text-ink" : "text-soft hover:text-ink"}`}>
        <Icon aria-hidden size={21} strokeWidth={1.9} />{label}
      </Link>
    </>
  );
}

export function Menu({ owner, dark, add }: { owner: boolean; dark: boolean; add: (AddDetails & { savings: Account[]; photos: Photos }) | null }) {
  const path = usePathname();
  const elsewhere = [...places.filter((p) => !onPhoneBar.includes(p.href)), { href: "/account", label: "Account", icon: User }, ...(owner ? [{ href: "/admin", label: "Admin", icon: ShieldCheck }] : [])];
  const inMore = elsewhere.some((p) => p.href === path);

  return (
    <nav aria-label="Main" className="glass fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-20 rounded-[1.75rem] p-1.5 md:inset-x-auto md:inset-y-5 md:left-5 md:flex md:w-28 md:flex-col md:justify-between md:overflow-y-auto md:p-2">
      <Link href="/" aria-label="Money tracker, overview" className="mx-auto mt-2 hidden min-h-11 min-w-11 place-items-center rounded-full md:grid"><Coin size={40} /></Link>
      <ul className="hidden gap-1 md:grid">
        {places.map((p) => <li key={p.href} className="relative"><Place {...p} here={path === p.href} /></li>)}
      </ul>
      <div className="hidden justify-center md:flex">
        <Link href="/account" aria-label="Account" aria-current={path === "/account" ? "page" : undefined} className={extra}><User aria-hidden size={20} /></Link>
        {owner && <Link href="/admin" aria-label="Admin" aria-current={path === "/admin" ? "page" : undefined} className={extra}><ShieldCheck aria-hidden size={20} /></Link>}
      </div>
      <form action={toggleTheme} className="hidden justify-center md:flex">
        <button className={extra} aria-label={dark ? "Use light colours" : "Use dark colours"}>{dark ? <Sun aria-hidden size={20} /> : <Moon aria-hidden size={20} />}</button>
      </form>

      {/* On a phone: the three used most, everything else under More, and Add in the middle. */}
      <ul className="grid grid-cols-5 items-center md:hidden">
        {places.slice(0, 2).map((p) => <li key={p.href} className="relative"><Place {...p} here={path === p.href} /></li>)}
        <li className="grid place-items-center">
          {add ? (
            <Sheet title="Add" label="Add spending, salary, a transfer or files" className="grid size-14 cursor-pointer place-items-center rounded-full bg-solid text-on-solid active:scale-95" trigger={<Plus aria-hidden size={26} />}>
              <AddAny {...add} />
            </Sheet>
          ) : <Link href="/start" aria-label="Set up" className="grid size-14 place-items-center rounded-full bg-solid text-on-solid"><Plus aria-hidden size={26} /></Link>}
        </li>
        <li className="relative"><Place {...places[2]} here={path === places[2].href} /></li>
        <li key={path}>
          <Sheet title="More" className={`${slot} cursor-pointer ${inMore ? "bg-raised text-ink" : "text-soft"}`} trigger={<><Ellipsis aria-hidden size={21} />More</>}>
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
