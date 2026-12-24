/** Water filling a card from the bottom. `level` runs from 0 to 1. The card always says the figure too. */
export function Water({ level, coins = false }: { level: number; coins?: boolean }) {
  const height = Math.min(1, Math.max(0, level)) * 100;
  if (height === 0) return null;
  return (
    <div aria-hidden className="absolute inset-x-0 bottom-0 -z-10 bg-linear-to-b from-water to-water-deep" style={{ height: `${height}%` }}>
      <svg aria-hidden className="water-wave absolute bottom-[calc(100%-1px)] left-0 h-4 w-[140%] text-water" viewBox="0 0 280 16" preserveAspectRatio="none" fill="currentColor">
        <path d="M0 9 C35 0 70 0 105 8 S175 17 210 8 S260 2 280 8 V16.5 H0 Z" />
      </svg>
      {coins && <div className="absolute -top-6 right-6 flex -space-x-2"><Coin /><Coin className="mt-2 [animation-delay:200ms]" /><Coin className="[animation-delay:400ms]" /></div>}
    </div>
  );
}

export function Coin({ size = 30, className = "" }: { size?: number; className?: string }) {
  return (
    <svg aria-hidden width={size} height={size} viewBox="0 0 32 32" className={`coin shrink-0 ${className}`}>
      <circle cx="16" cy="16" r="15" fill="var(--coin-edge)" />
      <circle cx="16" cy="15" r="14" fill="var(--coin)" />
      <circle cx="16" cy="15" r="10.5" fill="none" stroke="var(--coin-shine)" strokeWidth="1.5" />
      <path d="M20.5 10.6a5.6 5.6 0 1 0 0 8.8M10 13.6h7M10 16.4h7" fill="none" stroke="var(--coin-edge)" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}
