"use client";

export default function ErrorPage({ retry }: { retry: () => void }) {
  return (
    <main className="grid min-h-dvh place-items-center p-4">
      <div className="card card-plain w-full max-w-md">
        <h1 className="display mb-3">That didn’t load.</h1>
        <p className="mb-6 text-soft">Nothing was changed. Try again in a moment.</p>
        <button className="button" onClick={retry}>Try again</button>
      </div>
    </main>
  );
}
