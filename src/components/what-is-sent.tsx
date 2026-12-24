/** Said wherever photo reading can be turned on, so nobody agrees to it without seeing this. */
export const WhatIsSent = () => (
  <details className="mb-3">
    <summary className="min-h-11 cursor-pointer content-center font-medium">What is sent, and where</summary>
    <ul className="small grid list-disc gap-1.5 pl-5 text-soft">
      <li>Photos go to Groq, an outside AI service, made smaller and without their location. Everything you can see in the photo is sent, so crop out anything private.</li>
      <li>So does the text of photos and PDFs, with long card and account numbers hidden.</li>
      <li>For a payment the app can’t work out: its name, amount and direction. The name can be a person’s.</li>
      <li>Your budget names, and a few earlier choices that match.</li>
      <li>Never your balance, your history, or a whole bank statement. Statements are read by this app.</li>
    </ul>
  </details>
);
