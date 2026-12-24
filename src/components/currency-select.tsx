"use client";

import { currencies, type Currency } from "@/lib/money/format";
import { Select } from "./money-fields";

/** Nothing is assumed: someone setting up has to choose. */
export function CurrencySelect({ value, hint }: { value?: Currency; hint?: string }) {
  return (
    <div>
      <Select label="Your currency" name="currency" defaultValue={value ?? ""} required
        options={[...(value ? [] : [["", "Choose"] as [string, string]]), ...Object.entries(currencies).map(([code, c]): [string, string] => [code, `${c.name}, ${c.sign}`])]} />
      {hint && <p className="small mt-1.5 text-soft">{hint}</p>}
    </div>
  );
}
