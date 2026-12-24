"use client";
// Answering a request from the office (0590). The database checks the person, the link, the queue and confidentiality; the
// one-time key makes a double click post once.
import { useState } from "react";
import { useAsk } from "@/components/student/ask-form";
import { Fld, Note, Textarea } from "@/ui/parts";
import { Choices, StateButton } from "@/ui/kit";

export type FormResult = { ok?: string; error?: string; go?: string } | null;

export function ReplyForm({ id, status, action }: { id: number; status: string; action: (prev: FormResult, f: FormData) => Promise<FormResult> }) {
  const { key, state, run, busy } = useAsk(action);
  const [then, setThen] = useState("");
  const [seen, setSeen] = useState(state);
  if (seen !== state) { setSeen(state); setThen(""); } // sent: back to keeping the status
  return (
    <form action={run} className="space-y-5">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="idem" value={key} />
      <input type="hidden" name="then" value={then} />
      <Fld label="Reply" htmlFor="rq-body"><Textarea id="rq-body" name="body" rows={4} maxLength={8000} key={`b${key}`} /></Fld>
      <Fld label="Status after this"><Choices label="Status after this" value={then} onChange={([v]) => setThen(v)}
        options={[{ value: "", label: `Leave as ${status.toLowerCase()}` }, { value: "in_progress", label: "In progress" }, { value: "waiting", label: "Waiting on them" }, { value: "resolved", label: "Resolved" }]} /></Fld>
      <StateButton type="submit" state={busy ? "working" : "ready"} ready="Send" working="Sending" done="Sent" disabled={!key} />
      {state?.error ? <Note ok={false}>{state.error}</Note> : state?.ok && <Note ok>{state.ok}</Note>}
    </form>
  );
}
