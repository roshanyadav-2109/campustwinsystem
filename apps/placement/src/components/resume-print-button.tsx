"use client";
import { btnPrimary } from "@/components/ui";

// Browser print (save as PDF from the print dialog). No PDF is made on the server.
export function ResumePrintButton() {
  return <button type="button" onClick={() => window.print()} className={btnPrimary}>Print or save as PDF</button>;
}
