"use client";

export function PrintButton() {
  return (
    <button type="button" onClick={() => window.print()} className="inline-flex h-8 items-center rounded-md bg-black px-3 text-[13px] font-medium text-white">Print</button>
  );
}
