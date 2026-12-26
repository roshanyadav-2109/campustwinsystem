"use client";
// Matching staff with their HR record: who came from HR and waits here, and who is linked already.
import { useState } from "react";
import { Btn } from "@/ui/parts";
import { ConfirmDialog } from "@/ui/kit";
import { Field, Select } from "@/components/ui/field";
import { Facts, None, Records, useClosePanel } from "@/components/student/record-list";
import { Notice, State, useAct } from "@/components/student/records";
import { PanelForm, Problem, SettingsHead, Views } from "@/components/settings/kit";
import { staffAct, syncPeople } from "../people-actions";

type Linked = { id: number; staff_id: number; name: string; code: string; designation: string | null; department: string | null; status: string | null; by: string; exited: boolean };
type Offer = { id: number; name: string; code: string | null; detail: string | null; rehire_staff_id?: number | null; rehire_staff_name?: string | null };
type Free = { id: number; name: string; code: string | null };
export type StaffPanel = { can_manage: boolean; on?: boolean; linked?: Linked[]; offers?: Offer[]; free?: Free[]; waiting_other?: number };
type Act = ReturnType<typeof useAct>;

const BACK = { href: "/dashboard/settings/linked", label: "Linked products" };
const BY: Record<string, string> = { code: "Same employee code", login: "Same sign-in", office: "The office" };
const ROLES: [string, string][] = [["subject_teacher", "Subject teacher"], ["class_teacher", "Class teacher"], ["office", "Office"], ["transport", "Transport"], ["support", "Support"]];

/** maySync: the head or IT coordinator, who may also send the departments to HR. */
export function StaffMatching({ panel, maySync }: { panel: StaffPanel; maySync: boolean }) {
  const act = useAct();
  const top = useAct();
  const [ending, setEnding] = useState<Linked | null>(null);
  if (!panel.can_manage) return <><SettingsHead title="Match staff with HR" back={BACK} /><None art="no-results">Only the office, the head or the IT coordinator can match staff.</None></>;
  if (!panel.on) return <><SettingsHead title="Match staff with HR" back={BACK} /><None>The link that brings staff from HR is off. Turn it on under Linked products.</None></>;
  const linked = panel.linked ?? [], offers = panel.offers ?? [], free = panel.free ?? [];
  return (
    <div>
      <SettingsHead title="Match staff with HR" back={BACK} actions={<>
        {maySync && <Btn kind="quiet" disabled={top.pending} onClick={() => top.run(() => syncPeople("campustwin_hr_staff"))}>Find matches and send departments</Btn>}
        <Btn disabled={top.pending} onClick={() => top.run(() => staffAct("offer_all", {}))}>Show everyone in HR not linked</Btn>
        <Btn kind="primary" disabled={top.pending} onClick={() => top.run(() => staffAct("match", {}))}>Find matches</Btn>
      </>} />
      {(panel.waiting_other ?? 0) > 0 && <p className="mb-5">{panel.waiting_other} staff added here are waiting for HR to add or link them.</p>}
      <Problem act={top} className="mb-5" />
      <Views label="Match staff with HR" items={[
        { id: "waiting", label: offers.length ? `Waiting for you, ${offers.length}` : "Waiting for you", body: (
          <Records label="Waiting for you" none="Nobody is waiting. New people in HR appear here." search="Name or code" onOpen={() => act.setProblem(null)}
            columns={[{ label: "Name in HR", width: "32%" }, { label: "Employee code" }, { label: "Work" }, { label: "Was here before" }]}
            rows={offers.map((o) => ({ id: o.id, name: o.name, find: o.code ?? "", cells: [o.name, o.code, o.detail, o.rehire_staff_id ? o.rehire_staff_name ?? "Yes" : ""], body: <OfferPanel o={o} free={free} act={act} /> }))} />
        ) },
        { id: "linked", label: "Linked", body: (
          <Records label="Linked" none="Nobody is linked yet." search="Name or code" onOpen={() => act.setProblem(null)}
            columns={[{ label: "Name", width: "28%" }, { label: "Employee code" }, { label: "Designation" }, { label: "Department", wide: true }, { label: "Matched by", wide: true }]}
            rows={linked.map((l) => ({ id: l.id, name: l.name, find: l.code, cells: [<span key="n">{l.name}{l.exited && <small className="block font-normal">Left</small>}</span>, l.code, l.designation, l.department, BY[l.by] ?? l.by],
              body: <Facts facts={[["Employee code", l.code], ["Designation", l.designation], ["Department", l.department], ["Matched by", BY[l.by] ?? l.by], ["Now", l.exited ? <State key="x" kind="word" word="Left" /> : null]]} />,
              foot: <Btn kind="danger" onClick={() => { act.setProblem(null); setEnding(l); }}>Unlink</Btn> }))} />
        ) },
      ]} />
      <ConfirmDialog open={!!ending} onClose={() => { act.setProblem(null); setEnding(null); }} title={`Unlink ${ending?.name ?? ""} from HR?`} confirm="Unlink" keep="Keep the link" busy={act.pending} error={act.problem}
        onConfirm={() => ending && act.run(() => staffAct("unpair", { link: ending.id }), () => setEnding(null))}>Their name, phone, designation and department are then no longer taken from HR.</ConfirmDialog>
      <Notice said={act.said ?? top.said} onClose={() => { act.hush(); top.hush(); }} />
    </div>
  );
}

function OfferPanel({ o, free, act }: { o: Offer; free: Free[]; act: Act }) {
  const close = useClosePanel();
  const [staff, setStaff] = useState("");
  const [role, setRole] = useState("subject_teacher");
  return (
    <div className="space-y-8">
      <Facts facts={[["Employee code", o.code], ["Work", o.detail]]} />
      {o.rehire_staff_id ? <Btn kind="primary" disabled={act.pending} onClick={() => act.run(() => staffAct("pair", { offer: o.id, staff: o.rehire_staff_id! }), close)}>Link to {o.rehire_staff_name ?? "the earlier record"}, back again</Btn> : null}
      <section><h3 className="t-h2 mb-3">Already here</h3>
        <PanelForm act={act} save="Link" ready={!!staff} onSave={() => act.run(() => staffAct("pair", { offer: o.id, staff: Number(staff) }), close)}>
          <Field label="Staff member" htmlFor="sm-staff"><Select id="sm-staff" required value={staff} onChange={(e) => setStaff(e.target.value)}><option value="">Choose</option>{free.map((f) => <option key={f.id} value={f.id}>{f.name}{f.code ? ` (${f.code})` : ""}</option>)}</Select></Field>
        </PanelForm>
      </section>
      <section><h3 className="t-h2 mb-3">New here</h3>
        <Field label="Works as" htmlFor="sm-role"><Select id="sm-role" value={role} onChange={(e) => setRole(e.target.value)}>{ROLES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Field>
        <div className="mt-4 flex flex-wrap gap-2"><Btn disabled={act.pending} onClick={() => act.run(() => staffAct("add", { offer: o.id, role }), close)}>Add to the staff</Btn><Btn kind="quiet" disabled={act.pending} onClick={() => act.run(() => staffAct("ignore", { offer: o.id }), close)}>Ignore</Btn></div>
      </section>
    </div>
  );
}
