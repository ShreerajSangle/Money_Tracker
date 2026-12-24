"use server";

import { cookies } from "next/headers";

export async function toggleTheme() {
  const jar = await cookies();
  const theme = jar.get("theme")?.value === "dark" ? "light" : "dark";
  jar.set("theme", theme, { httpOnly: true, sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 365, secure: process.env.NODE_ENV === "production" });
}
