import "server-only";
import { join } from "node:path";
import { createWorker, PSM } from "tesseract.js";
import { pricesSure, rowsOf, textOfRows } from "./rows";

const letters = join(process.cwd(), "node_modules/@tesseract.js-data/eng/4.0.0_best_int");

/** The text of a photo, read here so the picture isn't sent anywhere. Null when a price isn't certain. */
export async function readPhoto(photo: Buffer): Promise<string | null> {
  // shortcut: English letters only, add another language's data when someone needs it.
  const reader = await createWorker("eng", 1, { langPath: letters, gzip: true, cacheMethod: "none", errorHandler: () => {} });
  try {
    // Loose pieces suit a phone screen, one block suits a till receipt.
    for (const mode of [PSM.SPARSE_TEXT, PSM.SINGLE_BLOCK]) {
      await reader.setParameters({ tessedit_pageseg_mode: mode });
      const { data } = await reader.recognize(photo, { rotateAuto: true }, { blocks: true, text: false });
      const words = (data.blocks ?? []).flatMap((b) => b.paragraphs.flatMap((p) => p.lines.flatMap((l) => l.words))).map((w) => ({ text: w.text, sure: w.confidence, ...w.bbox }));
      const rows = rowsOf(words);
      if (pricesSure(words, rows)) return textOfRows(rows);
    }
    return null;
  } finally { await reader.terminate(); }
}
