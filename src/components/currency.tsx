"use client";

import { createContext, useContext, type ReactNode } from "react";
import { moneyIn, type Currency } from "@/lib/money/format";

const Chosen = createContext<Currency>("EUR");

/** Tells the forms below which currency this person uses. Pages get the same from loadMoney. */
export function CurrencyProvider({ currency, children }: { currency: Currency; children: ReactNode }) {
  return <Chosen value={currency}>{children}</Chosen>;
}
export const useMoney = () => moneyIn(useContext(Chosen));
