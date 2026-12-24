export default function Loading() {
  return (
    <div role="status" aria-label="Loading">
      <div className="skeleton mb-3 h-11 max-w-md" />
      <div className="skeleton mb-7 h-9 max-w-xs" />
      <div className="grid gap-5 lg:grid-cols-3">
        <div className="skeleton h-80" /><div className="skeleton h-80 lg:col-span-2" />
        <div className="skeleton h-72 lg:col-span-2" /><div className="skeleton h-72" />
      </div>
    </div>
  );
}
