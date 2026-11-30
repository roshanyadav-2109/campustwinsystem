"use client";

const btn = "inline-flex h-8 items-center rounded-md px-3 text-[13px] font-medium";

export function PrintButton() {
  return (
    <>
      <button type="button" onClick={() => window.print()} className={`${btn} bg-cx-text text-white hover:bg-black`}>
        Print or save as PDF
      </button>
      <button type="button" onClick={() => window.history.back()} className={`${btn} border border-cx-line-strong text-cx-text hover:bg-cx-raised`}>
        Back
      </button>
    </>
  );
}
