/** Said wherever photo reading can be turned on, so nobody agrees to it without seeing this. */
export const WhatIsSent = () => (
  <details className="mb-3">
    <summary className="min-h-11 cursor-pointer content-center font-medium">What is sent, and where</summary>
    <ul className="small grid list-disc gap-1.5 pl-5 text-soft">
      <li>The text of photos and PDFs goes to Groq, an outside AI service, with long card and account numbers hidden.</li>
      <li>The app reads photos itself. If it can’t be sure of a price, the photo goes to Groq too, made smaller and without its location. Everything you can see in it is sent, so crop out anything private.</li>
      <li>For a payment the app can’t work out: its name, amount and direction. The name can be a person’s.</li>
      <li>Your budget names, and a few earlier choices that match.</li>
      <li>Never your balance, your history, or a whole bank statement. Statements are read by this app.</li>
    </ul>
  </details>
);
