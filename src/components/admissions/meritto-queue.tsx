"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Card, CardBody } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/field";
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
    <li className="border-b border-hair p-3 last:border-0">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <p className="text-[14px] font-medium text-ink-900">{r.child_name ?? "No name"}</p>
        <span className="text-[12px] text-ink-500">{r.programme ?? "No course"}{r.campus ? `, ${r.campus}` : ""}</span>
        <span className="text-[12px] text-ink-500">Lead {r.external_id}{r.application_no ? `, application ${r.application_no}` : ""}</span>
        {!open && <span className="text-[12px] font-medium text-ink-700">{r.status === "rejected" ? `Rejected: ${r.reject_reason ?? ""}` : r.status === "merged" ? "Merged into an existing enquiry" : "Added to Admissions"}</span>}
      </div>
      <p className="text-[12px] text-ink-500">{[r.guardian_name, r.phone, r.email, r.dob, r.category].filter(Boolean).join(" · ")}{r.fee_amount != null ? ` · Fee Rs ${r.fee_amount}${r.pay_ref ? ` (${r.pay_ref})` : ""}` : ""}</p>
      {open && r.problems.length > 0 && <ul className="mt-1 text-[12px] text-down">{r.problems.map((p) => <li key={p}>{p}</li>)}</ul>}
      {open && dup && <p className="mt-1 text-[12px] text-gold-700">Looks like the enquiry for {dup.child_name} ({dup.phone}, {dup.status}).</p>}
      {open && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {!dup && <Select value={cls} onChange={(e) => setCls(e.target.value ? Number(e.target.value) : "")} className="h-8 w-56" aria-label="Class or programme">
            <option value="">Choose class or programme</option>{classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>}
          {dup && <Button size="sm" disabled={pending} onClick={() => start(async () => done(await acceptMeritto(r.id, null, dup.id)))}>Merge into that enquiry</Button>}
          <Button size="sm" variant={dup ? "subtle" : "primary"} disabled={pending || !cls} onClick={() => start(async () => done(await acceptMeritto(r.id, Number(cls), null)))}>{dup ? "Add as a new enquiry" : "Accept"}</Button>
          <Button size="sm" variant="ghost" onClick={() => setRejecting(!rejecting)}>Reject</Button>
        </div>
      )}
      {open && rejecting && (
        <div className="mt-2 flex gap-2"><Input value={why} onChange={(e) => setWhy(e.target.value)} placeholder="Reason" maxLength={300} aria-label="Reason" />
          <Button size="sm" variant="danger" disabled={pending || !why.trim()} onClick={() => start(async () => done(await rejectMeritto(r.id, why)))}>Reject</Button></div>
      )}
      {err && <p role="alert" className="mt-1 text-[13px] text-down">{err}</p>}
    </li>
  );
}

export function MerittoQueue({ rows, classes, dups }: { rows: IntakeRow[]; classes: { id: number; name: string }[]; dups: Dup[] }) {
  const waiting = rows.filter((r) => r.status === "new");
  const rest = rows.filter((r) => r.status !== "new");
  const byId = new Map(dups.map((d) => [d.id, d]));
  if (rows.length === 0) return <p className="text-[14px] text-ink-500">No confirmed students from Meritto yet.</p>;
  return (
    <div className="space-y-4">
      <Card><CardBody className="p-0">
        <p className="border-b border-hair p-3 text-[13px] font-medium text-ink-900">Waiting for review ({waiting.length})</p>
        {waiting.length === 0 ? <p className="p-3 text-[13px] text-ink-500">Nothing waiting.</p> : <ul>{waiting.map((r) => <Row key={r.id} r={r} classes={classes} dup={r.duplicate_enquiry ? byId.get(r.duplicate_enquiry) ?? null : null} />)}</ul>}
      </CardBody></Card>
      {rest.length > 0 && <Card><CardBody className="p-0"><p className="border-b border-hair p-3 text-[13px] font-medium text-ink-900">Handled</p>
        <ul>{rest.map((r) => <Row key={r.id} r={r} classes={classes} dup={null} />)}</ul></CardBody></Card>}
    </div>
  );
}
