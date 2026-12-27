"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import * as A from "@/app/console/billing-actions";
import { btnPrimary, btnGhost, btnDanger, inputCls, labelCls } from "@/components/console/ui";

// Contract terms, scheduled invoices and the student-growth true-up (migration 1021).
const Req = () => <span data-req aria-hidden className="text-cx-bad"> *</span>;
function Msg({ r }: { r: A.R | null }) {
  if (!r) return null;
  return r.ok ? (r.message ? <p role="status" className="text-[13px] text-cx-text-2">{r.message}</p> : null) : <p role="alert" className="text-[13px] text-cx-bad">{r.error}</p>;
}
function useDo() {
  const router = useRouter();
  const [res, setRes] = useState<A.R | null>(null);
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<A.R>, after?: () => void) => start(async () => { const r = await fn(); setRes(r); if (r.ok) { after?.(); router.refresh(); } });
  return { res, pending, run };
}
const field = (id: string, label: string, el: React.ReactNode, req?: boolean, cls = "") => (
  <div className={cls}><label className={labelCls} htmlFor={id}>{label}{req && <Req />}</label>{el}</div>
);

export function ContractForm({ id, start, allowance, countMd, every, startLocked }: { id: number; start: string | null; allowance: number; countMd: string; every: string; startLocked: boolean }) {
  const d = useDo();
  const [v, setV] = useState({ contract_start: start ?? "", allowance_pct: String(allowance), count_md: countMd, count_every: every });
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setV({ ...v, [k]: e.target.value });
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        {field("ct-start", "Contract start (blank: the go-live date)", <input id="ct-start" type="date" value={v.contract_start} onChange={set("contract_start")} disabled={startLocked} className={inputCls} />)}
        {field("ct-allow", "Allowance over the count (%)", <input id="ct-allow" inputMode="decimal" value={v.allowance_pct} onChange={set("allowance_pct")} className={inputCls} />, true)}
        {field("ct-md", "Count date (month-day)", <input id="ct-md" value={v.count_md} onChange={set("count_md")} placeholder="08-31" className={inputCls} />, true)}
        {field("ct-every", "Count", <select id="ct-every" value={v.count_every} onChange={set("count_every")} className={inputCls}>
          <option value="year">Once a year</option><option value="term">Each term (and six months later)</option></select>, true)}
      </div>
      {startLocked && <p className="text-[12.5px] text-cx-muted">The start date is fixed: later invoices were issued on it.</p>}
      <div className="flex items-center gap-3">
        <button type="button" className={btnPrimary} disabled={d.pending} onClick={() => d.run(() => A.saveContract(id, v))}>Save terms</button>
        <Msg r={d.res} />
      </div>
    </div>
  );
}

export function CountNow({ id, unit }: { id: number; unit: "user" | "student" }) {
  const d = useDo();
  return (
    <div className="space-y-2">
      <button type="button" className={btnGhost} disabled={d.pending} onClick={() => d.run(() => A.countStudents(id))}>Count {unit}s now</button>
      <Msg r={d.res} />
    </div>
  );
}

export function IssuePeriod({ id, year, period }: { id: number; year: number; period: number }) {
  const d = useDo();
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button type="button" className={btnPrimary} disabled={d.pending} onClick={() => d.run(() => A.issuePeriod(id, year, period))}>Issue invoice</button>
      <Msg r={d.res} />
    </span>
  );
}

export function TrueupActions({ id, status, canIssue }: { id: number; status: string; canIssue: boolean }) {
  const d = useDo(); const [note, setNote] = useState(""); const [mode, setMode] = useState<"" | "tell" | "waive">("");
  if (status !== "draft" && status !== "told") return null;
  return (
    <div className="mt-2 space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        {status === "draft" && <button type="button" className={btnPrimary} onClick={() => setMode("tell")}>Customer told</button>}
        {status === "told" && <button type="button" className={btnPrimary} disabled={d.pending || !canIssue} onClick={() => d.run(() => A.trueupIssue(id))}>Issue true-up invoice</button>}
        <button type="button" className={btnDanger} onClick={() => setMode("waive")}>Waive</button>
      </div>
      {mode && (
        <div className="flex flex-wrap items-end gap-2">
          {field(`tu-${id}-note`, mode === "tell" ? "How and to whom (e.g. emailed the principal)" : "Why it is waived", <input id={`tu-${id}-note`} value={note} onChange={(e) => setNote(e.target.value)} className={inputCls} />, true, "min-w-[260px] flex-1")}
          <button type="button" className={btnGhost} disabled={d.pending || note.trim().length < 3}
            onClick={() => d.run(() => (mode === "tell" ? A.trueupTold(id, note) : A.trueupWaive(id, note)), () => { setMode(""); setNote(""); })}>{mode === "tell" ? "Record heads-up" : "Waive true-up"}</button>
        </div>
      )}
      <Msg r={d.res} />
    </div>
  );
}
