// Reads the text pieces (with positions) of a text-based PDF in the browser with pdf.js (loaded only when a PDF is chosen).
// The worker file is served from /pdfjs/ (copied from pdfjs-dist/legacy/build). Nothing is uploaded: the file stays in the browser.
import type { Piece } from "./pdftable";

export async function readPdfPieces(data: Uint8Array, workerSrc = "/pdfjs/pdf.worker.min.mjs"): Promise<Piece[]> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = workerSrc;
  const doc = await pdfjs.getDocument({ data: data.slice(), isEvalSupported: false }).promise;
  if (doc.numPages > 200) throw new Error("This PDF has more than 200 pages. Split it or use the CSV or Excel statement.");
  const out: Piece[] = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const tc = await page.getTextContent();
    for (const it of tc.items) {
      if (!("str" in it) || !it.str.trim()) continue;
      const x = it.transform[4], y = it.transform[5];
      out.push({ s: it.str, x, x2: x + (it.width || it.str.length * 4), y, page: n });
    }
  }
  return out;
}
