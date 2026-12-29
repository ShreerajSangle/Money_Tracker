import type { Metadata, Viewport } from "next";
import { Instrument_Serif, Schibsted_Grotesk } from "next/font/google";
import { cookies } from "next/headers";
import "./globals.css";

const grotesk = Schibsted_Grotesk({ subsets: ["latin"], variable: "--font-grotesk" });
const remark = Instrument_Serif({ subsets: ["latin"], weight: "400", style: "italic", variable: "--font-remark" });

export const metadata: Metadata = {
  title: { default: "Money tracker", template: "%s, Money tracker" },
  description: "See where your money went, what changed, and whether you’re on track. A private budget tracker, by invitation.",
  applicationName: "Money tracker",
  robots: { index: false, follow: false },
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#d9cdb9" };

export default async function RootLayout({ children }: LayoutProps<"/">) {
  // Reading a cookie also keeps every page rendered per request, which the script policy needs.
  const jar = await cookies(), theme = jar.get("theme")?.value === "dark" ? "dark" : "light";
  return (
    <html lang="en-IE" data-theme={theme} data-motion={jar.get("motion")?.value === "still" ? "still" : undefined} className={`${grotesk.variable} ${remark.variable} antialiased`}>
      <body className="font-sans">{children}</body>
    </html>
  );
}
