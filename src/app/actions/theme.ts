"use server";

import { cookies } from "next/headers";

/** How the app looks on this device. Neither says anything about the person or their money. */
async function flip(name: string, one: string, other: string) {
  const jar = await cookies();
  jar.set(name, jar.get(name)?.value === one ? other : one, { httpOnly: true, sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 365, secure: process.env.NODE_ENV === "production" });
}
export async function toggleTheme() { await flip("theme", "dark", "light"); }
export async function toggleMotion() { await flip("motion", "still", "moving"); }
