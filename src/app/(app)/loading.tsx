/** The same shape as every working screen, so nothing jumps when it arrives. */
export default function Loading() {
  return (
    <div role="status" aria-label="Loading">
      <div className="skeleton mb-3 h-11 max-w-md" />
      <div className="skeleton mb-7 h-9 max-w-xs" />
      <div className="screen"><div className="skeleton h-[32rem]" /><div className="stack"><div className="skeleton h-72" /><div className="skeleton h-48" /></div></div>
    </div>
  );
}
