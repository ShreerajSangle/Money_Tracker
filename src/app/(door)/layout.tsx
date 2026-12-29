import { SiteFooter } from "@/components/site-footer";
import { Logo } from "@/components/water";

export default function DoorLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="grid min-h-dvh grid-rows-[auto_1fr_auto] justify-items-center p-4">
      <header className="w-full max-w-md"><Logo /></header>
      <main className="w-full max-w-md self-center py-4"><div className="card card-plain md:p-8">{children}</div></main>
      <SiteFooter className="w-full max-w-md" />
    </div>
  );
}
