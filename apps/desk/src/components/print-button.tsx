"use client";

// Opens the browser's print dialog (the report pages hide their controls when printed).
export function PrintButton({ className }: { className: string }) {
  return <button type="button" onClick={() => window.print()} className={`${className} print:hidden`}>Print</button>;
}
