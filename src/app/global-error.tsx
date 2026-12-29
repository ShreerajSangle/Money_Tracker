"use client";

import "./globals.css";

/** Only when the whole page frame fails. It has to bring its own frame. */
export default function GlobalError({ retry }: { retry: () => void }) {
  return (
    <html lang="en-IE">
      <body className="font-sans">
        <title>That didn’t load, Money tracker</title>
        <main className="grid min-h-dvh place-items-center p-4">
          <div className="card card-plain w-full max-w-md">
            <h1 className="display mb-3">That didn’t load.</h1>
            <p className="mb-6 text-soft">Nothing was changed. Try again in a moment.</p>
            <button className="button" onClick={() => retry()}>Try again</button>
          </div>
        </main>
      </body>
    </html>
  );
}
