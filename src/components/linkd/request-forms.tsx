"use client";
import { useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/field";

// LINK-D (0590) forms: answer a request from the office inbox, raise one's own request, add to it. The database checks the
// person, the link, the queue and confidentiality; the one-time key makes a double click post once.
export type FormResult = { ok?: string; error?: string; go?: string } | null;
type Act = (prev: FormResult, f: FormData) => Promise<FormResult>;
const newKey = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);

function useAct(action: Act) {
  const router = useRouter();
  const [key, setKey] = useState("");
  const [state, run, busy] = useActionState(action, null);
  // a fresh one-time key after every result; made after hydration so server and browser markup match
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { setKey(newKey()); }, [state]);
  useEffect(() => { if (state?.go) router.push(state.go); else if (state?.ok) router.refresh(); }, [state, router]);
  return { key, state, run, busy };
}
function Msg({ state }: { state: FormResult }) {
  if (!state) return null;
  return state.error ? <p role="alert" className="text-[13px] text-down">{state.error}</p> : state.ok ? <p role="status" className="text-[13px] text-up">{state.ok}</p> : null;
}

export function ReplyForm({ id, status, action }: { id: number; status: string; action: Act }) {
  const { key, state, run, busy } = useAct(action);
  return (
    <form action={run} className="space-y-3">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="idem" value={key} />
      <Field label="Message" htmlFor="rq-body"><Textarea id="rq-body" name="body" rows={5} maxLength={8000} key={`b${key}`} /></Field>
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Then" htmlFor="rq-then">
          <Select id="rq-then" name="then" defaultValue="" key={`t${key}`}>
            <option value="">Keep the status ({status.replace("_", " ")})</option>
            <option value="in_progress">In progress</option>
            <option value="waiting">Waiting on requester</option>
            <option value="resolved">Resolved</option>
          </Select>
        </Field>
        <Button type="submit" disabled={busy || !key}>{busy ? "Sending…" : "Send"}</Button>
      </div>
      <Msg state={state} />
    </form>
  );
}

type FieldDef = { key: string; label: string; kind: string; required: boolean; options: string[] | null; help: string | null };
const AUTO = (f: FieldDef) => f.kind === "student_ref" || f.key === "employee_id" || f.key === "employee_code";

export function NewRequestForm({ type, action }: { type: { id: number; description: string | null; confidential: boolean; fields: FieldDef[] }; action: Act }) {
  const { key, state, run, busy } = useAct(action);
  return (
    <form action={run} className="space-y-3">
      <input type="hidden" name="type_id" value={type.id} />
      <input type="hidden" name="idem" value={key} />
      {type.description && <p className="text-[13px] text-ink-500">{type.description}</p>}
      {type.confidential && <p className="text-[13px] text-ink-500">This goes only to the committee that handles it. Nobody else at the institution sees it.</p>}
      <Field label="Subject" htmlFor="nr-subject"><Input id="nr-subject" name="subject" required maxLength={200} /></Field>
      {type.fields.filter((f) => !AUTO(f) && f.kind !== "file").map((f) => (
        <Field key={f.key} label={f.kind === "multiselect" && f.required ? <>{f.label}<span className="text-cx-bad"> *</span></> : `${f.label}${f.required ? "" : " (optional)"}`} htmlFor={`nr-${f.key}`} hint={f.help ?? undefined}>
          {f.kind === "longtext" ? <Textarea id={`nr-${f.key}`} name={`f:${f.key}`} required={f.required} rows={3} />
            : f.kind === "select" ? (
              <Select id={`nr-${f.key}`} name={`f:${f.key}`} required={f.required} defaultValue="">
                <option value="" disabled={f.required}>Choose</option>
                {(f.options ?? []).map((o) => <option key={o} value={o}>{o}</option>)}
              </Select>)
            : f.kind === "multiselect" ? (
              <span className="flex flex-wrap gap-3">{(f.options ?? []).map((o) => <label key={o} className="flex items-center gap-1.5 text-[13px]"><input type="checkbox" name={`m:${f.key}`} value={o} />{o}</label>)}</span>)
            : <Input id={`nr-${f.key}`} name={`${f.kind === "number" ? "n" : "f"}:${f.key}`} required={f.required} type={f.kind === "date" ? "date" : f.kind === "number" ? "number" : "text"} />}
        </Field>
      ))}
      {type.fields.some(AUTO) && <p className="text-[12.5px] text-ink-500">Your ID is added from your record.</p>}
      <Field label="Details" htmlFor="nr-desc"><Textarea id="nr-desc" name="description" rows={5} maxLength={8000} /></Field>
      <Button type="submit" disabled={busy || !key}>{busy ? "Sending…" : "Send request"}</Button>
      <Msg state={state} />
    </form>
  );
}

export function MyReplyForm({ reqRef, action }: { reqRef: string; action: Act }) {
  const { key, state, run, busy } = useAct(action);
  return (
    <form action={run} className="space-y-3">
      <input type="hidden" name="ref" value={reqRef} />
      <Textarea name="body" rows={4} required maxLength={8000} aria-label="Message" key={`m${key}`} />
      <Button type="submit" disabled={busy}>{busy ? "Sending…" : "Send"}</Button>
      <Msg state={state} />
    </form>
  );
}
