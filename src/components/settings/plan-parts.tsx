"use client";
// The parts of Plan, activity and health that need the browser: asking for another plan, and the filters of the changes.
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Filter, FilterBar } from "@/ui/parts";
import { Field, Select, Textarea } from "@/components/ui/field";
import { PanelButton, useClosePanel } from "@/components/student/record-list";
import { Notice, useAct } from "@/components/student/records";
import { requestUpgrade } from "@/app/dashboard/settings/admin/actions";
import { PanelForm } from "./kit";

type Plan = { code: string; name: string };
export function ChangePlan({ plans, current }: { plans: Plan[]; current: string }) {
  const act = useAct();
  const others = plans.filter((p) => p.code !== current);
  if (!others.length) return null;
  return <><PanelButton label="Change plan"><PlanForm others={others} act={act} /></PanelButton><Notice said={act.said} onClose={act.hush} /></>;
}
function PlanForm({ others, act }: { others: Plan[]; act: ReturnType<typeof useAct> }) {
  const close = useClosePanel();
  const [plan, setPlan] = useState(others[0].code);
  const [note, setNote] = useState("");
  return (
    <PanelForm act={act} save="Ask for this plan" working="Sending" ready={!!plan} onSave={() => act.run(() => requestUpgrade({ plan, note }), close, "Request sent. The Eternity team will confirm it.")}>
      <Field label="Move to" htmlFor="plan-to"><Select id="plan-to" required value={plan} onChange={(e) => setPlan(e.target.value)}>{others.map((p) => <option key={p.code} value={p.code}>{p.name}</option>)}</Select></Field>
      <Field label="Anything we should know" htmlFor="plan-note"><Textarea id="plan-note" rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      <p>The Eternity team confirms it. Everything in the plan then switches on by itself.</p>
    </PanelForm>
  );
}

export function ChangeFilters({ base, who, what, people, kinds, children }: { base: string; who: string; what: string; people: string[]; kinds: string[]; children?: React.ReactNode }) {
  const router = useRouter();
  const go = (w: string, k: string) => router.push(`${base}?${new URLSearchParams({ view: "activity", ...(w && { who: w }), ...(k && { what: k }) })}`, { scroll: false });
  const all = (first: string, list: string[], on: string) => [{ value: "", label: first }, ...(on && !list.includes(on) ? [on, ...list] : list).map((v) => ({ value: v, label: v }))];
  return (
    <FilterBar clear={who || what ? `${base}?view=activity` : null} right={children}>
      <Filter label="Person" value={who} changed={!!who} onChange={(v) => go(v, what)} options={all("Everyone", people, who)} />
      <Filter label="Record" value={what} changed={!!what} onChange={(v) => go(who, v)} options={all("All", kinds, what)} />
    </FilterBar>
  );
}
