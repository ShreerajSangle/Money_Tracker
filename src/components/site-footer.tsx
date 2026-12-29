import Link from "next/link";

const links = [["/privacy", "Privacy"], ["/terms", "Terms"], ["/cookies", "Cookies"], ["/delete-data", "Delete your data"], ["/contact", "Contact"]] as const;

export function SiteFooter({ className = "" }: { className?: string }) {
  return (
    <footer className={`small text-soft ${className}`}>
      <nav aria-label="About this site"><ul className="flex flex-wrap gap-x-5">
        {links.map(([href, name]) => <li key={href}><Link href={href} className="link inline-flex min-h-11 items-center">{name}</Link></li>)}
      </ul></nav>
    </footer>
  );
}
