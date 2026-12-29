"use client";

import { useId, useState } from "react";

const MAX_BYTES = 4 * 1024 * 1024, MAX_SIDE = 1600;

/** Redraws a photo smaller. The copy has no location or other hidden details in it. */
export async function shrink(photo: File) {
  const picture = await createImageBitmap(photo, { imageOrientation: "from-image" });
  const scale = Math.min(1, MAX_SIDE / Math.max(picture.width, picture.height));
  const canvas = Object.assign(document.createElement("canvas"), { width: Math.round(picture.width * scale), height: Math.round(picture.height * scale) });
  const ink = canvas.getContext("2d")!;
  ink.fillStyle = "white"; // see-through parts would turn black
  ink.fillRect(0, 0, canvas.width, canvas.height);
  ink.drawImage(picture, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.82));
  if (!blob) throw new Error("no picture");
  return new File([blob], "receipt.jpg", { type: "image/jpeg" });
}

/** `photoOnly` is for a picture of a goal, which can't be a PDF. */
export function ReceiptField({ label = "Photo or PDF of the bill", name = "receipt", photoOnly = false }: { label?: string; name?: string; photoOnly?: boolean }) {
  const id = useId();
  const [problem, setProblem] = useState("");
  async function prepare(input: HTMLInputElement) {
    const file = input.files?.[0];
    setProblem("");
    if (!file) return;
    // Until the smaller copy is ready the form can't be sent, so the original never leaves the device.
    input.setCustomValidity("One moment, getting the photo ready.");
    try {
      if (file.type.startsWith("image/")) {
        const ready = new DataTransfer();
        ready.items.add(await shrink(file));
        input.files = ready.files;
      } else if (photoOnly) { input.value = ""; setProblem("Choose a photo."); }
      else if (file.size > MAX_BYTES) { input.value = ""; setProblem("That file is over 4 MB. Try a smaller one."); }
    } catch { input.value = ""; setProblem("That photo couldn’t be read. Try another one."); }
    input.setCustomValidity("");
  }
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block font-medium">{label} <span className="font-normal text-soft">(optional)</span></label>
      <input id={id} type="file" name={name} accept={`image/jpeg,image/png,image/webp${photoOnly ? "" : ",application/pdf"}`} className="field file-field" onChange={(e) => prepare(e.currentTarget)} />
      {problem && <p role="alert" className="small mt-1.5 text-alert">{problem}</p>}
    </div>
  );
}
