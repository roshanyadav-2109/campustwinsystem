"use client";
import { useActionState, useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { certificateDownload, requestCertificate, withdrawCertificateRequest } from "@/app/dashboard/certificates/actions";

// Ask for a certificate (0946). A one-time key makes a double click send once.
const newKey = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);

export function CertRequestForm({ kinds, students, parent }: { kinds: { key: string; label: string }[]; students: { id: number; name: string }[]; parent: boolean }) {
  const router = useRouter();
  const [key, setKey] = useState("");
  const [state, run, busy] = useActionState(requestCertificate, null);
  // a fresh one-time key after every result; made after hydration so server and browser markup match
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { setKey(newKey()); }, [state]);
  useEffect(() => { if (state?.ok) router.refresh(); }, [state, router]);
  return (
    <form action={run} className="space-y-3">
      <input type="hidden" name="idem" value={key} />
      {parent && students.length > 1 ? (
        <Field label="Which child" htmlFor="ce-child">
          <Select id="ce-child" name="student_id" required defaultValue="">
            <option value="" disabled>Choose</option>
            {students.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </Select>
        </Field>
      ) : <input type="hidden" name="student_id" value={students[0]?.id ?? ""} />}
      {parent && students.length === 1 && <p className="text-[13px] text-ink-500">For {students[0].name}</p>}
      <div className="grid gap-3 sm:grid-cols-[1fr_120px]">
        <Field label="Certificate" htmlFor="ce-kind">
          <Select id="ce-kind" name="kind" required defaultValue="">
            <option value="" disabled>Choose</option>
            {kinds.map((k) => <option key={k.key} value={k.key}>{k.label}</option>)}
          </Select>
        </Field>
        <Field label="Copies" htmlFor="ce-copies">
          <Input id="ce-copies" name="copies" type="number" min={1} max={5} defaultValue={1} required />
        </Field>
      </div>
      <Field label="What it is for (optional)" htmlFor="ce-purpose">
        <Textarea id="ce-purpose" name="purpose" rows={2} maxLength={300} placeholder="Bank loan, passport, scholarship" />
      </Field>
      <div className="flex items-center gap-3">
        <Button type="submit" disabled={busy || !key}>{busy ? "Sending" : "Send to the office"}</Button>
        {state?.error && <p role="alert" className="text-[13px] text-down">{state.error}</p>}
        {state?.ok && <p role="status" className="text-[13px] text-up">{state.ok}</p>}
      </div>
    </form>
  );
}

export function WithdrawButton({ id }: { id: number }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  return (
    <span className="inline-flex items-center gap-2">
      <button type="button" disabled={pending} className="text-[12.5px] text-ink-500 underline hover:text-ink-900"
        onClick={() => start(async () => { const r = await withdrawCertificateRequest(id); if (r.ok) router.refresh(); else setErr(r.error); })}>
        {pending ? "Withdrawing" : "Withdraw"}
      </button>
      {err && <span role="alert" className="text-[12px] text-down">{err}</span>}
    </span>
  );
}

export function DownloadButton({ id }: { id: number }) {
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  return (
    <span className="inline-flex items-center gap-2">
      <Button size="sm" variant="subtle" disabled={pending}
        onClick={() => start(async () => { const r = await certificateDownload(id); if (r.ok) window.location.assign(r.url); else setErr(r.error); })}>
        {pending ? "Opening" : "Download"}
      </Button>
      {err && <span role="alert" className="text-[12px] text-down">{err}</span>}
    </span>
  );
}
