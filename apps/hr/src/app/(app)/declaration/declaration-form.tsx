"use client";
import { useRef, useState } from "react";
import { prepareProof, saveDeclaration } from "./actions";
import { DOC_MAX_BYTES, DOC_TYPES } from "@/lib/people";
import { btnPrimary, inputCls, labelCls } from "@/components/ui";

type Section = { code: string; label: string; cap: number | null; kind: string };
type Item = { code: string; declared_amount: number; description: string | null; proof_key: string | null; status: string; verified_amount: number | null };
type Row = { amount: string; description: string; proof_key: string | null; proof_name: string | null; status: string; verified: number | null };

// Form 124 data: regime, rent, savings and other deductions, each with an optional proof sent straight to
// private storage. Payroll checks the proofs; once they are checked only verified amounts count.
export function DeclarationForm({ employeeId, fy, sections, items, regime: r0, metro: m0, prevIncome: pi0, prevTds: pt0, payroll, locked }: {
  employeeId: number; fy: string; sections: Section[]; items: Item[]; regime: string; metro: boolean; prevIncome: number; prevTds: number; payroll: boolean; locked: boolean;
}) {
  const byCode = new Map(items.map((i) => [i.code, i]));
  const [regime, setRegime] = useState(r0);
  const [metro, setMetro] = useState(m0);
  const [prevIncome, setPrevIncome] = useState(String(pi0 || ""));
  const [prevTds, setPrevTds] = useState(String(pt0 || ""));
  const [rows, setRows] = useState<Record<string, Row>>(
    Object.fromEntries(sections.map((s) => {
      const i = byCode.get(s.code);
      return [s.code, { amount: i ? String(i.declared_amount) : "", description: i?.description ?? "", proof_key: i?.proof_key ?? null, proof_name: i?.proof_key ? "Proof attached" : null, status: i?.status ?? "declared", verified: i?.verified_amount ?? null }];
    })),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const files = useRef<Record<string, HTMLInputElement | null>>({});
  const set = (code: string, patch: Partial<Row>) => setRows((r) => ({ ...r, [code]: { ...r[code], ...patch } }));

  async function attach(code: string) {
    const f = files.current[code]?.files?.[0];
    if (!f) return;
    setError(null);
    if (!DOC_TYPES.includes(f.type)) return setError("Upload a PDF, Word file or image (JPEG, PNG, WebP).");
    if (f.size > DOC_MAX_BYTES) return setError("A file can be up to 10 MB.");
    setBusy(true);
    try {
      const p = await prepareProof(employeeId, f.type, f.size);
      if ("error" in p) return setError(p.error);
      const put = await fetch(p.url, { method: "PUT", body: f, headers: { "Content-Type": f.type } });
      if (!put.ok) return setError("The file could not be sent. Please try again.");
      set(code, { proof_key: p.key, proof_name: f.name });
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    setError(null);
    setBusy(true);
    try {
      const res = await saveDeclaration({
        employeeId, fy, regime, metro, prevIncome, prevTds,
        items: sections.map((s) => ({ code: s.code, amount: Number(rows[s.code].amount) || 0, description: rows[s.code].description, proof_key: rows[s.code].proof_key })),
      });
      if (res?.error) setError(res.error);
      if (res?.ok) { window.dispatchEvent(new CustomEvent("eternity:toast", { detail: res.ok })); window.location.reload(); }
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  const label = (s: string) => (s === "verified" ? "Verified" : s === "rejected" ? "Rejected" : "Declared");
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <div><label htmlFor="d-regime" className={labelCls}>Tax regime</label>
          <select id="d-regime" value={regime} onChange={(e) => setRegime(e.target.value)} disabled={locked} className={inputCls}><option value="new">New regime</option><option value="old">Old regime (with deductions)</option></select></div>
        <label className="flex items-end gap-2 pb-2 text-[13px] text-cx-text-2"><input type="checkbox" checked={metro} onChange={(e) => setMetro(e.target.checked)} disabled={locked} /> I live in a metro city (Delhi, Mumbai, Kolkata, Chennai)</label>
      </div>
      {payroll && (
        <div className="grid gap-3 sm:grid-cols-3">
          <div><label htmlFor="d-pi" className={labelCls}>Salary earlier this year, before joining (Rs)</label><input id="d-pi" inputMode="decimal" value={prevIncome} onChange={(e) => setPrevIncome(e.target.value)} className={inputCls} /></div>
          <div><label htmlFor="d-pt" className={labelCls}>Tax already deducted by the earlier employer (Rs)</label><input id="d-pt" inputMode="decimal" value={prevTds} onChange={(e) => setPrevTds(e.target.value)} className={inputCls} /></div>
        </div>
      )}
      {regime === "new" && <p className="text-[12.5px] text-cx-muted">The new regime allows the standard deduction only; the items below apply under the old regime.</p>}
      <div className="divide-y divide-cx-line rounded-md border border-cx-line">
        {sections.map((s) => {
          const r = rows[s.code];
          return (
            <div key={s.code} className="grid gap-3 p-3 sm:grid-cols-6">
              <div className="sm:col-span-2"><p className="text-[13.5px] font-medium text-cx-text">{s.label}</p><p className="text-[12px] text-cx-faint">{s.kind === "rent" ? "Rent paid in the year" : s.cap ? `Up to Rs ${s.cap.toLocaleString("en-IN")}` : "No cap"}</p></div>
              <div><label className={labelCls}>Amount (Rs)</label><input inputMode="decimal" value={r.amount} onChange={(e) => set(s.code, { amount: e.target.value })} disabled={locked} className={inputCls} /></div>
              <div className="sm:col-span-2"><label className={labelCls}>Proof</label>
                <input ref={(el) => { files.current[s.code] = el; }} type="file" accept={DOC_TYPES.join(",")} onChange={() => attach(s.code)} disabled={locked} className={inputCls} />
                {r.proof_name && <p className="mt-1 text-[12px] text-cx-muted">{r.proof_name}</p>}</div>
              <div className="text-[12.5px] text-cx-muted">{r.amount ? `${label(r.status)}${r.status === "verified" && r.verified !== null ? `: Rs ${Number(r.verified).toLocaleString("en-IN")}` : ""}` : ""}</div>
            </div>
          );
        })}
      </div>
      <div className="flex items-center gap-3">
        <button type="button" onClick={save} disabled={busy || locked} className={btnPrimary}>{busy ? "Working" : "Save declaration"}</button>
        {locked && <span className="text-[12.5px] text-cx-muted">Proofs are being checked. Ask payroll to reopen your declaration to change it.</span>}
      </div>
      {error && <p role="alert" className="text-[13px] text-cx-bad">{error}</p>}
    </div>
  );
}
