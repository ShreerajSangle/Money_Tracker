"use client";

import { Check, CircleAlert, FileUp, LoaderCircle } from "lucide-react";
import Link from "next/link";
import { useContext, useId, useState } from "react";
import { addFile, setSmart } from "@/app/actions/drafts";
import { ActionForm, CloseSheet } from "./action-form";
import { shrink } from "./receipt-field";
import { WhatIsSent } from "./what-is-sent";

export type Photos = "on" | "off" | "none";

type Row = { name: string; state: "waiting" | "adding" | "done" | "failed"; text: string };
const marks = { waiting: null, adding: <LoaderCircle aria-hidden size={18} className="animate-spin motion-reduce:animate-none" />, done: <Check aria-hidden size={18} />, failed: <CircleAlert aria-hidden size={18} className="text-alert" /> };
const statements = ".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/** Many at once, sent one by one. Everything lands in the review card, and nothing counts until it's approved there. */
export function AddFiles({ photos }: { photos: Photos }) {
  const smart = photos === "on", close = useContext(CloseSheet);
  const id = useId(), [rows, setRows] = useState<Row[]>([]), [busy, setBusy] = useState(false);
  async function send(files: File[]) {
    setBusy(true);
    setRows(files.map((f) => ({ name: f.name, state: "waiting", text: "Waiting" })));
    const mark = (at: number, state: Row["state"], text: string) => setRows((all) => all.map((r, i) => (i === at ? { ...r, state, text } : r)));
    for (const [i, file] of files.entries()) {
      mark(i, "adding", "Adding");
      try {
        const form = new FormData(), photo = file.type.startsWith("image/");
        form.set("file", photo ? await shrink(file) : file, file.name);
        const result = await addFile(form);
        mark(i, result.error ? "failed" : "done", result.error ?? result.note ?? "Added");
      } catch { mark(i, "failed", "It wasn’t added. Check it opens, and try again."); }
    }
    setBusy(false);
  }
  return (
    <div className="grid gap-4">
      {photos === "off" && (
        <div className="border-b border-line pb-5">
          <h3 className="font-semibold">Add photos of receipts and bills</h3>
          <p className="mt-1 text-soft">An outside AI service, Groq, reads them for you. Turn this on first. You can turn it off in Account.</p>
          <WhatIsSent />
          <ActionForm action={setSmart} hidden={{ on: "1" }} submit="Turn on photos" stay />
        </div>
      )}
      <p className="text-soft">{smart ? "Receipts, bills, screenshots of payments, or a bank statement as Excel or CSV. Choose as many as you like." : "A bank statement saved as Excel or CSV."} You’ll check everything before it counts.</p>
      <div>
        <label htmlFor={id} className="mb-1.5 block font-medium">Files</label>
        <input id={id} type="file" multiple disabled={busy} accept={smart ? `image/jpeg,image/png,image/webp,application/pdf,${statements}` : statements} className="field file-field"
          onChange={(e) => { const files = [...e.currentTarget.files ?? []]; e.currentTarget.value = ""; if (files.length) void send(files); }} />
      </div>
      {photos === "none" && <p className="small text-soft">Photos can’t be read on this site yet, because it has no Groq key.</p>}
      {rows.length > 0 && (
        <>
          <ul aria-live="polite" className="divide-y divide-line">
            {rows.map((r, i) => (
              <li key={i} className="grid grid-cols-[1.25rem_minmax(0,1fr)] items-start gap-3 py-2.5">
                <span className="mt-0.5">{marks[r.state] ?? <FileUp aria-hidden size={18} className="text-soft" />}</span>
                <div className="min-w-0"><p className="truncate font-medium">{r.name}</p><p className={`small ${r.state === "failed" ? "text-alert" : "text-soft"}`}>{r.text}</p></div>
              </li>
            ))}
          </ul>
          {!busy && rows.some((r) => r.state === "done") && <Link href="/spending#review" className="button" onClick={() => close?.()}>Go to review</Link>}
        </>
      )}
    </div>
  );
}
