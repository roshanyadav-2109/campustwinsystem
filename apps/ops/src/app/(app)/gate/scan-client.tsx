"use client";
import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { inputCls, labelCls } from "@/components/ui";
import { gateScan, type ScanResult } from "./actions";

// Gate scan: a QR / barcode reader types the code and presses Enter. Students' ID card QR (or admission number), staff
// employee codes and visitor badge numbers are understood. A student going out without an approved pass is flagged.
export function ScanClient({ unit, school }: { unit: number; school: boolean }) {
  const router = useRouter();
  const ref = useRef<HTMLInputElement>(null);
  const [dir, setDir] = useState<"in" | "out">("in");
  const [att, setAtt] = useState(true);
  const [res, setRes] = useState<ScanResult | null>(null);
  const [pending, start] = useTransition();
  const go = (code: string) => start(async () => {
    if (!code.trim()) return;
    const r = await gateScan(unit, code, dir, school && att);
    setRes(r);
    if (ref.current) { ref.current.value = ""; ref.current.focus(); }
    router.refresh();
  });
  const btn = (d: "in" | "out", label: string) => (
    <button type="button" aria-pressed={dir === d} onClick={() => { setDir(d); setRes(null); ref.current?.focus(); }}
      className={`h-10 flex-1 rounded-md border text-[14px] font-medium ${dir === d ? "border-cx-text bg-cx-text text-white" : "border-cx-line-strong bg-cx-card text-cx-text"}`}>{label}</button>
  );
  const tone = !res ? "" : res.flagged ? "border-cx-bad" : res.ok ? "border-cx-ok" : "border-cx-line-strong";
  return (
    <div className="max-w-lg space-y-3">
      <div className="flex gap-2">{btn("in", "Coming in")}{btn("out", "Going out")}</div>
      {school && dir === "in" && (
        <label className="flex items-center gap-2 text-[13px] text-cx-text-2"><input type="checkbox" checked={att} onChange={(e) => setAtt(e.target.checked)} /> Mark students present (morning arrival)</label>
      )}
      <div>
        <label className={labelCls} htmlFor="gate-code">Scan the card or badge, or type the code and press Enter</label>
        <input id="gate-code" ref={ref} autoFocus autoComplete="off" disabled={pending} className={`${inputCls} h-12 text-[17px]`}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); go((e.target as HTMLInputElement).value); } }} />
      </div>
      {res && (
        <div role="status" className={`rounded-md border-2 p-3 ${tone}`}>
          {res.name && <p className="text-[17px] font-semibold text-cx-text">{res.name}{res.detail ? <span className="ml-2 text-[13.5px] font-normal text-cx-muted">{res.detail}</span> : null}</p>}
          <p className={`text-[15px] ${res.flagged || !res.ok ? "text-cx-bad" : "text-cx-text-2"}`}>{res.message}</p>
        </div>
      )}
    </div>
  );
}
