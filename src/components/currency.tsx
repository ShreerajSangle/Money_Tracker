"use client";

import { createContext, useContext, type ReactNode } from "react";
import { moneyIn, type Currency } from "@/lib/money/format";

const Chosen = createContext<Currency>("EUR"), Zone = createContext("Europe/Dublin");

/** Tells the parts below which currency and time zone this person uses. Pages get the same from loadMoney. */
export function CurrencyProvider({ currency, zone = "Europe/Dublin", children }: { currency: Currency; zone?: string; children: ReactNode }) {
  return <Chosen value={currency}><Zone value={zone}>{children}</Zone></Chosen>;
}
export const useMoney = () => moneyIn(useContext(Chosen));
export const useZone = () => useContext(Zone);
