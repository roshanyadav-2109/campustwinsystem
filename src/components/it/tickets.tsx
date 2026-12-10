"use client";
import { useActionState, useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { raiseTicket, replyTicket, setTicketStatus } from "@/app/dashboard/it/actions";

const newKey = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);
const PRODUCTS: [string, string][] = [["campustwin", "CampusTwin"], ["finance", "Finance"], ["hr", "HR"], ["desk", "Desk"], ["ops", "Operations"], ["placement", "Placement"], ["alumni", "Alumni"], ["other", "Other"]];

export function TicketForm({ title, product, context }: { title: string; product: string; context: string }) {
  const router = useRouter();
  const [key, setKey] = useState("");
  const [state, run, busy] = useActionState(raiseTicket, null);
  // a fresh one-time key after every result, made after hydration (a double click sends once)
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { setKey(newKey()); }, [state]);
  useEffect(() => { if (state?.id) router.push(`/dashboard/it/tickets/${state.id}`); }, [state, router]);
  return (
    <form action={run} className="space-y-3">
      <input type="hidden" name="idem" value={key} />
      <input type="hidden" name="context" value={context} />
      <Field label="Title" htmlFor="tk-title">
        <Input id="tk-title" name="title" required minLength={3} maxLength={160} defaultValue={title} />
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Product" htmlFor="tk-product">
          <Select id="tk-product" name="product" required defaultValue={PRODUCTS.some(([v]) => v === product) ? product : "other"}>
            {PRODUCTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </Select>
        </Field>
        <Field label="Priority" htmlFor="tk-priority">
          <Select id="tk-priority" name="priority" required defaultValue="normal">
            <option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option><option value="urgent">Urgent</option>
          </Select>
        </Field>
      </div>
      <Field label="What happened (optional)" htmlFor="tk-body">
        <Textarea id="tk-body" name="body" rows={5} maxLength={8000} placeholder="What you see, who it affects, since when" />
      </Field>
      {context && <p className="text-[12.5px] text-ink-500">The problem details are attached.</p>}
      <div className="flex items-center gap-3">
        <Button type="submit" disabled={busy || !key}>{busy ? "Sending" : "Send to Eternity"}</Button>
        {state?.error && <p role="alert" className="text-[13px] text-down">{state.error}</p>}
        {state?.ok && <p role="status" className="text-[13px] text-up">{state.ok}</p>}
      </div>
    </form>
  );
}

export function TicketReply({ id }: { id: number }) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="space-y-2">
      <Field label="Reply" htmlFor="tk-reply">
        <Textarea id="tk-reply" required rows={3} maxLength={8000} value={text} onChange={(e) => setText(e.target.value)} />
      </Field>
      <div className="flex items-center gap-3">
        <Button type="button" disabled={pending || !text.trim()}
          onClick={() => start(async () => { const r = await replyTicket(id, text); if (r.ok) { setText(""); setErr(null); router.refresh(); } else setErr(r.error); })}>
          {pending ? "Sending" : "Send"}
        </Button>
        {err && <p role="alert" className="text-[13px] text-down">{err}</p>}
      </div>
    </div>
  );
}

export function TicketStatusButton({ id, resolved }: { id: number; resolved: boolean }) {
  const router = useRouter();
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <span className="inline-flex items-center gap-2">
      <Button size="sm" variant="subtle" disabled={pending}
        onClick={() => start(async () => { const r = await setTicketStatus(id, resolved ? "open" : "resolved"); if (r.ok) router.refresh(); else setErr(r.error); })}>
        {pending ? "Saving" : resolved ? "Open again" : "Mark resolved"}
      </Button>
      {err && <span role="alert" className="text-[12px] text-down">{err}</span>}
    </span>
  );
}
