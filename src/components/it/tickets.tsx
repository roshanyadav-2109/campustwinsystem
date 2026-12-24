"use client";
// Tickets to Eternity: the form, a reply, and closing or opening one again.
import { useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Btn } from "@/ui/parts";
import { Choices, Icon, StateButton } from "@/ui/kit";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { Notice, useAct } from "@/components/student/records";
import { FormGroup, PanelForm, Problem, Whole } from "@/components/settings/kit";
import { raiseTicket, replyTicket, setTicketStatus } from "@/app/dashboard/it/actions";

const newKey = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);
const PRODUCTS: [string, string][] = [["campustwin", "CampusTwin"], ["finance", "Finance"], ["hr", "HR"], ["desk", "Desk"], ["ops", "Operations"], ["placement", "Placement"], ["alumni", "Alumni"], ["other", "Other"]];

export function TicketForm({ title, product, context }: { title: string; product: string; context: string }) {
  const router = useRouter();
  const [key, setKey] = useState("");
  const [priority, setPriority] = useState("normal");
  const [state, run, busy] = useActionState(raiseTicket, null);
  // a fresh one-time key after every result, made after hydration (a double click sends once)
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { setKey(newKey()); }, [state]);
  useEffect(() => { if (state?.id) router.push(`/dashboard/it/tickets/${state.id}`); }, [state, router]);
  return (
    <form action={run}>
      <input type="hidden" name="idem" value={key} />
      <input type="hidden" name="context" value={context} />
      <input type="hidden" name="priority" value={priority} />
      <FormGroup title="What is wrong">
        <Whole><Field label="In a few words" htmlFor="tk-title"><Input id="tk-title" name="title" required minLength={3} maxLength={160} defaultValue={title} /></Field></Whole>
        <Whole><Field label="What happened" htmlFor="tk-body" hint="What you see, who has the problem, and since when."><Textarea id="tk-body" name="body" rows={6} maxLength={8000} /></Field></Whole>
        {context && <Whole><p>The details of the problem are attached.</p></Whole>}
      </FormGroup>
      <FormGroup title="Where and how urgent">
        <Whole><Field label="Product" htmlFor="tk-product"><Select id="tk-product" name="product" required defaultValue={PRODUCTS.some(([v]) => v === product) ? product : "other"}>{PRODUCTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Field></Whole>
        <Whole><p className="kc-label mb-2 font-semibold">Priority</p><Choices label="Priority" name="tk-prio" value={priority} onChange={([v]) => setPriority(v)} options={[{ value: "low", label: "Low" }, { value: "normal", label: "Normal" }, { value: "high", label: "High" }, { value: "urgent", label: "Urgent" }]} /></Whole>
        <Whole>
          {state?.error && <p role="alert" className="kc-warn mb-3"><Icon name="warning-circle" size={18} />{state.error}</p>}
          {state?.ok && <p role="status" className="mb-3">{state.ok}</p>}
          <StateButton type="submit" state={busy ? "working" : "ready"} ready="Send to Eternity" working="Sending" done="Sent" disabled={!key} />
        </Whole>
      </FormGroup>
    </form>
  );
}

export function TicketReply({ id }: { id: number }) {
  const act = useAct();
  const [text, setText] = useState("");
  return (
    <>
      <PanelForm act={act} save="Send" working="Sending" ready={!!text.trim()} onSave={() => act.run(() => replyTicket(id, text), () => setText(""), "Reply sent")}>
        <Field label="Your reply" htmlFor="tk-reply"><Textarea id="tk-reply" required rows={4} maxLength={8000} value={text} onChange={(e) => setText(e.target.value)} /></Field>
      </PanelForm>
      <Notice said={act.said} onClose={act.hush} />
    </>
  );
}

export function TicketStatusButton({ id, resolved }: { id: number; resolved: boolean }) {
  const act = useAct();
  return (
    <>
      <Problem act={act} />
      <Btn icon={resolved ? "arrow-clockwise" : "check"} disabled={act.pending} onClick={() => act.run(() => setTicketStatus(id, resolved ? "open" : "resolved"), undefined, resolved ? "Open again" : "Marked resolved")}>{resolved ? "Open again" : "Mark resolved"}</Btn>
      <Notice said={act.said} onClose={act.hush} />
    </>
  );
}
