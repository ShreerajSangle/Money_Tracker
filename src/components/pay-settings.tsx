"use client";

import { useEffect, useRef, useState } from "react";
import type { PaySchedule } from "@/lib/money/dates";
import { Field } from "./forms";
import { Amount, Select } from "./money-fields";

type Cadence = PaySchedule["cadence"];
const days: [string, string][] = [["1", "Monday"], ["2", "Tuesday"], ["3", "Wednesday"], ["4", "Thursday"], ["5", "Friday"], ["6", "Saturday"], ["7", "Sunday"]];
const often: [Cadence, string][] = [["weekly", "Every week"], ["fortnightly", "Every two weeks"], ["four-weekly", "Every four weeks"], ["monthly", "Every month"], ["irregular", "No fixed payday"]];

export function PaySettings({ cadence: now, payday, next, typical, cushion }: { cadence: Cadence | ""; payday?: number; next?: string; typical?: string; cushion?: string }) {
  const [cadence, setCadence] = useState(now);
  return (
    <>
      <Select label="How often you’re paid" name="cadence" value={cadence} onChange={(e) => setCadence(e.target.value as Cadence)} required options={[...(now ? [] : [["", "Choose"] as [string, string]]), ...often]} />
      {cadence === "weekly" && <Select label="Payday" name="payday" defaultValue={String(payday ?? 5)} options={days} />}
      {["fortnightly", "four-weekly", "monthly"].includes(cadence) && (
        <Field label="Your next payday" name="next" type="date" defaultValue={next} required hint={cadence === "monthly" ? "Paid on the last day? Choose the 31st, and shorter months are handled for you." : undefined} />
      )}
      {cadence === "irregular"
        ? <p className="small text-soft">We’ll plan one week at a time. Add your salary whenever it arrives.</p>
        : cadence && <Amount label="A typical pay" name="typical" defaultValue={typical} placeholder="450" hint="Only used to look ahead. You enter what really arrived." />}
      <Amount label="Cushion" name="cushion" defaultValue={cushion} placeholder="100" hint="Money you never want to dip below. It’s left out of what you can spend." />
    </>
  );
}

/** Sends this device's time zone, so "today" is right wherever someone lives. */
export function DeviceZone() {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { input.current!.value = Intl.DateTimeFormat().resolvedOptions().timeZone; }, []);
  return <input ref={input} type="hidden" name="zone" />;
}
