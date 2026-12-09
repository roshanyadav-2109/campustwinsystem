"use client";
// Meritto intake: confirmed students waiting for the office (accept, merge or reject), then the handled ones.
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "@/components/ui/hover-link";
import { TextField } from "@/components/admissions/fields";
import { AdmCard } from "@/components/admissions/ct-parts";
import { acceptMeritto, rejectMeritto } from "@/app/dashboard/settings/meritto/actions";

export type IntakeRow = {
  id: number; external_id: string; status: "new" | "accepted" | "merged" | "rejected"; child_name: string | null; dob: string | null; phone: string | null; email: string | null;
  guardian_name: string | null; programme: string | null; campus: string | null; application_no: string | null; category: string | null; fee_amount: number | null;
  pay_ref: string | null; pay_date: string | null; class_id: number | null; problems: string[]; duplicate_enquiry: number | null; reject_reason: string | null; created_at: string;
};
type Dup = { id: number; child_name: string; phone: string; status: string };

function Row({ r, classes, dup }: { r: IntakeRow; classes: { id: number; name: string }[]; dup: Dup | null }) {
  const router = useRouter();
  const [cls, setCls] = useState<number | "">(r.class_id ?? "");
  const [why, setWhy] = useState("");
  const [rejecting, setRejecting] = useState(false);
  const [err, setErr] = useState("");
  const [pending, start] = useTransition();
  const done = (r2: { ok: boolean; error?: string }) => { if (r2.ok) router.refresh(); else setErr(r2.error ?? ""); };
  const open = r.status === "new";
  return (
    <li className="border-b border-[var(--ct-line)] py-3 last:border-0">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="text-[14px] font-medium">{r.child_name ?? "No name"}</span>
        <span className="ct-meta">{r.programme ?? "No course"}{r.campus ? `, ${r.campus}` : ""}</span>
        <span className="ct-meta">Lead <span className="ct-code">{r.external_id}</span>{r.application_no ? <>, application <span className="ct-code">{r.application_no}</span></> : ""}</span>
        {!open && (
          <span className={`ct-status ml-auto ${r.status === "rejected" ? "text-[var(--ct-muted)]" : "ct-ok"}`}>
            {r.status === "rejected" ? `Rejected: ${r.reject_reason ?? ""}` : r.status === "merged" ? "Merged into an existing enquiry" : "Added to Admissions"}
          </span>
        )}
      </div>
      <p className="ct-meta mt-0.5">{[r.guardian_name, r.phone, r.email, r.dob, r.category].filter(Boolean).join(" ")}{r.fee_amount != null ? ` Fee ₹${Number(r.fee_amount).toLocaleString("en-IN")}${r.pay_ref ? ` (${r.pay_ref})` : ""}` : ""}</p>
      {open && r.problems.length > 0 && <ul className="mt-1.5 flex flex-col gap-0.5">{r.problems.map((p) => <li key={p} className="ct-needs">{p}</li>)}</ul>}
      {open && dup && <p className="ct-needs mt-1.5">Looks like the enquiry for {dup.child_name} ({dup.phone}, {dup.status})</p>}
      {open && (
        <div className="mt-2.5 flex flex-wrap items-center gap-2">
          {!dup && (
            <label className="text-[12px] text-ink-700">Class or programme<select required value={cls} onChange={(e) => setCls(e.target.value ? Number(e.target.value) : "")} className="ct-select w-56" aria-label="Class or programme">
              <option value="">Choose</option>{classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select></label>
          )}
          {dup && <button type="button" className="ct-btn ct-btn-primary" disabled={pending} onClick={() => start(async () => done(await acceptMeritto(r.id, null, dup.id)))}>Merge into that enquiry</button>}
          <button type="button" className={`ct-btn${dup ? "" : " ct-btn-primary"}`} disabled={pending || !cls} onClick={() => start(async () => done(await acceptMeritto(r.id, Number(cls), null)))}>{dup ? "Add as a new enquiry" : "Accept"}</button>
          <button type="button" className="ct-btn ct-btn-quiet" aria-expanded={rejecting} onClick={() => setRejecting(!rejecting)}>Reject</button>
        </div>
      )}
      {open && rejecting && (
        <div className="mt-2 flex max-w-[520px] items-end gap-2">
          <div className="flex-1"><TextField label="Reason" value={why} max={300} onChange={setWhy} /></div>
          <button type="button" className="ct-btn" disabled={pending || !why.trim()} onClick={() => start(async () => done(await rejectMeritto(r.id, why)))}>Reject</button>
        </div>
      )}
      {err && <p role="alert" className="ct-status ct-warn mt-1.5">{err}</p>}
    </li>
  );
}

export function MerittoQueue({ rows, classes, dups }: { rows: IntakeRow[]; classes: { id: number; name: string }[]; dups: Dup[] }) {
  const waiting = rows.filter((r) => r.status === "new");
  const rest = rows.filter((r) => r.status !== "new");
  const byId = new Map(dups.map((d) => [d.id, d]));
  if (rows.length === 0) {
    return (
      <section className="ct-card px-5 py-12 text-center">
        <div className="text-[15px] font-semibold">No confirmed students from Meritto yet</div>
        <Link href="/dashboard/settings/meritto" className="ct-meta ct-link mt-1 inline-block">Check the Meritto connection</Link>
      </section>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      <AdmCard icon="admissions" title="Waiting for review" right={<span className={`ct-fig text-[18px]${waiting.length ? "" : " is-zero"}`}>{waiting.length}</span>}>
        {waiting.length === 0 ? (
          <div className="flex items-center gap-3 pt-4">
            <span className="ct-clear is-check"><svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="square" aria-hidden><path d="M4.5 10.5L8.25 14.25L15.5 6.5" /></svg></span>
            <div className="text-[15px] font-semibold">Nothing waiting</div>
          </div>
        ) : (
          <ul className="mt-2">{waiting.map((r) => <Row key={r.id} r={r} classes={classes} dup={r.duplicate_enquiry ? byId.get(r.duplicate_enquiry) ?? null : null} />)}</ul>
        )}
      </AdmCard>
      {rest.length > 0 && (
        <AdmCard icon="check" title="Handled" right={<span className="ct-meta">{rest.length}</span>}>
          <ul className="mt-2">{rest.map((r) => <Row key={r.id} r={r} classes={classes} dup={null} />)}</ul>
        </AdmCard>
      )}
    </div>
  );
}
