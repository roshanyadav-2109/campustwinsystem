"use client";
import { useActionState, useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { Btn, Note } from "@/ui/parts";
import { Choices, ConfirmDialog, StateButton } from "@/ui/kit";
import { useClosePanel } from "@/components/student/record-list";
import { certificateDownload, requestCertificate, withdrawCertificateRequest } from "@/app/dashboard/certificates/actions";

// Ask for a certificate (0946), in the side panel. A one-time key makes a double click send once.
const newKey = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);

export function CertRequestForm({ kinds, students, parent }: { kinds: { key: string; label: string }[]; students: { id: number; name: string }[]; parent: boolean }) {
  const router = useRouter();
  const [key, setKey] = useState("");
  const [kind, setKind] = useState("");
  const [state, run, busy] = useActionState(requestCertificate, null);
  // a fresh one-time key after every result; made after hydration so server and browser markup match
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { setKey(newKey()); }, [state]);
  useEffect(() => { if (state?.ok) router.refresh(); }, [state, router]);
  return (
    <form action={run} className="space-y-5">
      <input type="hidden" name="idem" value={key} />
      {parent && students.length > 1 ? (
        <Field label="Child" htmlFor="ce-child">
          <Select id="ce-child" name="student_id" required defaultValue="">
            <option value="" disabled>Choose</option>
            {students.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </Select>
        </Field>
      ) : <input type="hidden" name="student_id" value={students[0]?.id ?? ""} />}
      {parent && students.length === 1 && <p className="text-[14px] text-ink-900">For {students[0].name}</p>}
      {kinds.length > 5 ? (
        <Field label="Certificate" htmlFor="ce-kind">
          <Select id="ce-kind" name="kind" required value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="" disabled>Choose</option>
            {kinds.map((k) => <option key={k.key} value={k.key}>{k.label}</option>)}
          </Select>
        </Field>
      ) : (
        <Field label={<>Certificate<span className="text-down"> *</span></>}>
          <Choices label="Certificate" name="kind" required options={kinds.map((k) => ({ value: k.key, label: k.label }))} value={kind} onChange={(v) => setKind(v[0])} />
        </Field>
      )}
      <Field label="What do you need it for?" htmlFor="ce-purpose">
        <Textarea id="ce-purpose" name="purpose" rows={2} maxLength={300} placeholder="Bank loan, passport, scholarship" />
      </Field>
      <Field label="Copies" htmlFor="ce-copies"><Input id="ce-copies" name="copies" type="number" min={1} max={5} defaultValue={1} required className="w-24" /></Field>
      <StateButton type="submit" state={busy ? "working" : state?.error ? "failed" : state?.ok ? "done" : "ready"} ready="Send to the office" working="Sending" done="Sent" disabled={!key} />
      {state?.error && <Note ok={false}>{state.error}</Note>}
      {state?.ok && <Note ok>{state.ok}</Note>}
    </form>
  );
}

export function WithdrawButton({ id }: { id: number }) {
  const router = useRouter();
  const close = useClosePanel();
  const [asking, setAsking] = useState(false);
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  return (
    <>
      <Btn kind="danger" icon="trash" onClick={() => setAsking(true)}>Withdraw the request</Btn>
      <ConfirmDialog open={asking} title="Withdraw this request?" confirm="Withdraw" busy={pending} error={err} onClose={() => { setAsking(false); setErr(null); }}
        onConfirm={() => start(async () => { const r = await withdrawCertificateRequest(id); if (r.ok) { setAsking(false); router.refresh(); close(); } else setErr(r.error); })} />
    </>
  );
}

/** main: the one main button of the side panel; otherwise the small one in the row. */
export function DownloadButton({ id, main }: { id: number; main?: boolean }) {
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  return (
    <span className={main ? "block w-full space-y-2" : "inline-flex items-center gap-2"}>
      <Btn kind={main ? "primary" : "secondary"} size={main ? 32 : 28} icon="download-simple" className={main ? "w-full" : ""} disabled={pending}
        onClick={() => start(async () => { setErr(null); const r = await certificateDownload(id); if (r.ok) window.location.assign(r.url); else setErr(r.error); })}>
        {pending ? "Opening" : "Download"}
      </Btn>
      {err && <Note ok={false}>{err}</Note>}
    </span>
  );
}
