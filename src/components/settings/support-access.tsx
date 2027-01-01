"use client";
// Support access: the CampusTwin officer who helps this institution, letting them in for a while, and when they were in before.
import { useState } from "react";
import { Btn } from "@/ui/parts";
import { Radio } from "@/ui/kit";
import { FactBlocks, Facts, None, PanelButton, Records, useClosePanel } from "@/components/student/record-list";
import { Line, Notice, State, useAct } from "@/components/student/records";
import { grantSupport, revokeSupport } from "@/app/dashboard/settings/support/actions";
import { istShort } from "@/lib/ist";
import { PanelForm, Problem, SettingsHead, Views } from "./kit";

type Officer = {
  id: number; name: string; email: string; phone: string | null;
  grant: { id: number; expires_at: string; can_write: boolean; granted_by: string | null } | null;
  request: { id: number; note: string | null; at: string } | null;
};
type History = { officer: string; at: string; expires_at: string; can_write: boolean; granted_by: string | null; revoked_at: string | null; revoked_by: string | null };
export type SupportInfo = { can_grant: boolean; officers: Officer[]; history: History[] };
type Act = ReturnType<typeof useAct>;

const LENGTHS: [number, string][] = [[2, "2 hours"], [24, "24 hours"], [168, "7 days"]];
const may = (write: boolean) => (write ? "Look and change" : "Look only");

export function SupportAccess({ info }: { info: SupportInfo }) {
  const act = useAct();
  const now = info.officers.length === 0 ? <None>No support officer is assigned to your institution yet. Contact CampusTwin.</None> : (
    <div className="grid gap-9">
      {!info.can_grant && <Line>Only the head of the institution can let support in.</Line>}
      {info.officers.map((o) => (
        <section key={o.id} aria-label={o.name}>
          <div className="mb-4 flex flex-wrap items-center gap-3">
            <h2 className="t-h2 mr-auto text-ink-900">{o.name}</h2>
            {info.can_grant && (o.grant
              ? <Btn kind="danger" disabled={act.pending} onClick={() => act.run(() => revokeSupport(o.grant!.id))}>End access now</Btn>
              : <PanelButton label="Let them in" title={`Let ${o.name} in`}><GrantForm o={o} act={act} /></PanelButton>)}
          </div>
          {o.request && !o.grant && <Line>Asked to be let in on {istShort(o.request.at)}{o.request.note ? `: ${o.request.note}` : ""}</Line>}
          <FactBlocks facts={[["Access now", o.grant ? <State key="a" kind="ok" word={may(o.grant.can_write)} full /> : "None"], ["Until", o.grant ? istShort(o.grant.expires_at) : null], ["Let in by", o.grant?.granted_by ?? null], ["Email", o.email], ["Phone", o.phone]]} />
          {o.grant && <Problem act={act} className="mt-3" />}
        </section>
      ))}
      <div className="flex flex-wrap items-center gap-3">Support sees nothing of yours unless you let them in. <PanelButton kind="quiet" size={28} label="What they can and can't see"><Limits /></PanelButton></div>
    </div>
  );
  return (
    <div>
      <SettingsHead title="Support access" />
      <Views label="Support access" items={[
        { id: "now", label: "Now", body: now },
        ...(info.history.length ? [{ id: "before", label: "Earlier", body: (
          <Records label="Earlier access"
            columns={[{ label: "Who", width: "24%" }, { label: "From" }, { label: "Until" }, { label: "Could" }, { label: "Let in by", wide: true }]}
            rows={info.history.map((h, i) => { const end = h.revoked_at ?? h.expires_at; return { id: i, name: h.officer, cells: [h.officer, istShort(h.at), istShort(end), may(h.can_write), h.granted_by],
              body: <Facts facts={[["From", istShort(h.at)], [h.revoked_at ? "Ended" : "Until", istShort(end)], ["Ended by", h.revoked_at ? h.revoked_by : null], ["Could", may(h.can_write)], ["Let in by", h.granted_by]]} /> }; })} />
        ) }] : []),
      ]} />
      <Notice said={act.said} onClose={act.hush} />
    </div>
  );
}

function Limits() {
  return (
    <div className="space-y-5">
      <div><h3 className="t-h2 mb-1.5">Never</h3><p>Medical records, salaries, identity documents, marks, fees and payment keys. They can&apos;t give anyone support access either.</p></div>
      <div><h3 className="t-h2 mb-1.5">If you allow changes</h3><p>They work here like your IT coordinator: setup, classes and courses, roles and positions (never the Head or Founder), allotments, files and storage, and adding students, parents and staff, also from Excel.</p></div>
      <div><h3 className="t-h2 mb-1.5">When it ends</h3><p>By itself at the time you choose, or when you end it.</p></div>
      <div><h3 className="t-h2 mb-1.5">What is written down</h3><p>Every page they open and every change they make is in the access log, marked CampusTwin Support.</p></div>
    </div>
  );
}

function GrantForm({ o, act }: { o: Officer; act: Act }) {
  const close = useClosePanel();
  const [hours, setHours] = useState(24);
  const [write, setWrite] = useState(false);
  return (
    <PanelForm act={act} save="Let them in" onSave={() => act.run(() => grantSupport(o.id, hours, write), close)}>
      <fieldset><legend className="kc-label mb-2 font-semibold">For how long</legend>{LENGTHS.map(([h, l]) => <Radio key={h} className="flex" name="sup-h" label={l} checked={hours === h} onChange={() => setHours(h)} />)}</fieldset>
      <fieldset><legend className="kc-label mb-2 font-semibold">What they may do</legend>
        <Radio className="flex" name="sup-w" label="Look only" checked={!write} onChange={() => setWrite(false)} />
        <Radio className="flex" name="sup-w" label="Look and change" help="Setup, roles and bringing in data." checked={write} onChange={() => setWrite(true)} />
      </fieldset>
      <Limits />
    </PanelForm>
  );
}
