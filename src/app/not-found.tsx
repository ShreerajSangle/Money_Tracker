import Link from "next/link";
import { Logo } from "@/components/water";

export const metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <div className="grid min-h-dvh grid-rows-[auto_1fr] justify-items-center p-4">
      <header className="w-full max-w-md"><Logo /></header>
      <main className="card card-plain w-full max-w-md self-center md:p-8">
        <h1 className="display">There’s nothing here.</h1>
        <p className="remark mb-5 mt-1">Your money is still where you left it.</p>
        <p className="mb-6 text-soft">The address may be mistyped, or the page has moved.</p>
        <div className="flex flex-wrap gap-2"><Link href="/" className="button">Go to Overview</Link><Link href="/spending" className="button button-quiet">Find a payment</Link></div>
      </main>
    </div>
  );
}
