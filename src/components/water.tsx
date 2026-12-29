import Link from "next/link";

/** Water filling a card from the bottom. `level` runs from 0 to 1. The card always says the figure too. */
export function Water({ level, coins = false }: { level: number; coins?: boolean }) {
  const height = Math.min(1, Math.max(0, level)) * 100;
  return (
    <div aria-hidden className="water absolute inset-0 -z-10 bg-linear-to-b from-water to-water-deep" style={{ transform: `translateY(${height ? 100 - height : 110}%)` }}>
      <svg aria-hidden className="water-wave absolute bottom-[calc(100%-1px)] left-0 h-4 w-[140%] text-water" viewBox="0 0 280 16" preserveAspectRatio="none" fill="currentColor">
        <path d="M0 9 C35 0 70 0 105 8 S175 17 210 8 S260 2 280 8 V16.5 H0 Z" />
      </svg>
      {coins && <div className="absolute -top-6 right-6 flex -space-x-2"><Coin className="coin" /><Coin className="coin mt-2 [animation-delay:200ms]" /><Coin className="coin [animation-delay:400ms]" /></div>}
    </div>
  );
}

export function Coin({ size = 30, className = "" }: { size?: number; className?: string }) {
  return (
    <svg aria-hidden width={size} height={size} viewBox="0 0 32 32" className={`shrink-0 ${className}`}>
      <circle cx="16" cy="16" r="15" fill="var(--coin-edge)" />
      <circle cx="16" cy="15" r="14" fill="var(--coin)" />
      <circle cx="16" cy="15" r="10.5" fill="none" stroke="var(--coin-shine)" strokeWidth="1.5" />
      <path d="M12.5 11.5v7M16 10v10M19.5 11.5v7" fill="none" stroke="var(--coin-edge)" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

/** The mark and the name, always the way home. */
export const Logo = ({ className = "" }: { className?: string }) => <Link href="/" className={`inline-flex min-h-11 items-center gap-2.5 font-semibold ${className}`}><Coin size={28} />Money tracker</Link>;
