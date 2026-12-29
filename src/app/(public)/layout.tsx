import Link from "next/link";
import { SiteFooter } from "@/components/site-footer";
import { Logo } from "@/components/water";
import { getAccess } from "@/lib/access";

export default async function PublicLayout({ children }: LayoutProps<"/">) {
  const inside = (await getAccess()).step === "ok";
  return (
    <div className="mx-auto grid min-h-dvh max-w-[76rem] grid-cols-1 grid-rows-[auto_1fr_auto] px-4 md:px-8">
      <header className="flex items-center justify-between gap-4 py-3">
        <Logo />
        <nav aria-label="Main"><Link href={inside ? "/" : "/sign-in"} className="button button-quiet">{inside ? "Open the app" : "Sign in"}</Link></nav>
      </header>
      <main className="min-w-0">{children}</main>
      <SiteFooter className="mt-16 border-t border-line py-4" />
    </div>
  );
}
