"use client";
import { useEffect, useState } from "react";
import { listActions, saveAction, deleteAction, staffList, type ActionRow } from "@/app/dashboard/accreditation/obe-actions";
import { saveCsv } from "@/components/accreditation/csv";
import { type Msg, Said, useRun, lv } from "@/components/accreditation/obe-ui";
import { PickOne } from "@/components/lead/pick";
import { Facts, usePanelOpen } from "@/components/student/record-list";
import { Records, State, day } from "@/components/student/records";
import { Btn, BtnRow, Fld, Input, Note, Select, Textarea } from "@/ui/parts";
import { ConfirmDialog, SidePanel } from "@/ui/kit";
import { StaffName } from "@/ui/student-name";

export type Gap = { id: number; code: string; final: number | null; target: number; met: boolean | null };
const STATUS = { open: "Open", done: "Done", dropped: "Dropped" };

// Targets and gaps (0490): for every CO / PO below its target, an action plan - what, who, by when, and the
// outcome when it is closed - the record NBA asks for under continuous improvement.
export function ActionPlans({ kind, outcomes, canPlan, canDelete, title }: { kind: "co" | "po"; outcomes: Gap[]; canPlan: boolean; canDelete: boolean; title: string }) {
  const [msg, setMsg] = useState<Msg>(null);
  const [rows, setRows] = useState<ActionRow[] | null>(null);
  const [staff, setStaff] = useState<{ id: number; name: string }[]>([]);
  const [open, setOpen] = usePanelOpen<string>(null);          // a plan's id, or "new"
  const [f, setF] = useState({ outcome: "", action: "", owner: "", due: "" });
  const [ended, setEnded] = useState("");
  const [sure, setSure] = useState(false);
  const ids = outcomes.map((o) => o.id), K = kind.toUpperCase();
  const refresh = async () => { const r = await listActions(kind === "co" ? { co: ids } : { po: ids }); if (r.ok) setRows(r.data); else { setRows([]); setMsg({ ok: false, text: r.error }); } };
  const { pending, start, run } = useRun(refresh, setMsg);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { start(async () => { await refresh(); if (!staff.length) { const s = await staffList(); if (s.ok) setStaff(s.data); } }); }, [ids.join(",")]);
  const gaps = outcomes.filter((o) => o.met === false), now = rows?.find((r) => String(r.id) === open);
  const code = (r: ActionRow) => outcomes.find((o) => o.id === (kind === "co" ? r.co_id : r.po_id))?.code ?? "";
  const name = (id: number | null) => staff.find((s) => s.id === id)?.name ?? "";
  const show = (id: string | null, outcome = "") => { setMsg(null); setEnded(""); setF({ outcome, action: "", owner: "", due: "" }); setOpen(id); };
  const plan = () => {
    const o = outcomes.find((x) => String(x.id) === f.outcome);
    if (!o) { setMsg({ ok: false, text: `Choose the ${K}.` }); return; }
    run((async () => {
      const r = await saveAction(null, { [kind === "co" ? "co_id" : "po_id"]: o.id, attained: o.final, target: o.target, action: f.action, owner_staff_id: f.owner ? Number(f.owner) : null, due_on: f.due || null });
      if (r.ok) setOpen(null);
      return r;
    })(), "Action planned.");
  };
  const close = (r: ActionRow, status: "done" | "dropped") => run((async () => {
    const x = await saveAction(r.id, { status, outcome: ended, action: r.action, owner_staff_id: r.owner_staff_id, due_on: r.due_on });
    if (x.ok) setOpen(null);
    return x;
  })(), status === "done" ? "Closed." : "Dropped.");
  if (!rows) return <p role="status">Opening the action plans</p>;
  return (
    <>
      {!open && <Said msg={msg} onClose={() => setMsg(null)} />}
      {gaps.length > 0 && <section className="mb-6 rounded-[8px] bg-panel p-4"><h2 className="mb-3 text-[16px] font-semibold">Below target</h2>
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{gaps.map((g) => <li key={g.id} className="flex items-center gap-3 rounded-[8px] bg-white px-4 py-3"><span className="min-w-0 flex-1"><b className="block font-semibold">{g.code}</b><span className="tabular-nums"><span className="text-down">{lv(g.final)}</span>/{lv(g.target)}</span></span>{canPlan && <Btn size={28} onClick={() => show("new", String(g.id))}>Plan</Btn>}</li>)}</ul></section>}
      <div className="mb-3 flex min-h-8 items-center gap-3"><h2 className="ct-h2 mr-auto">Action plans</h2><BtnRow>
        {rows.length > 0 && <Btn icon="download" onClick={() => saveCsv(`Action plans - ${title}.csv`, ["Outcome", "Attained", "Target", "Action", "Who", "By", "Status", "Outcome of the action", "Closed on"],
          rows.map((r) => [code(r), r.attained ?? "", r.target ?? "", r.action, name(r.owner_staff_id), r.due_on ?? "", r.status, r.outcome ?? "", r.closed_at?.slice(0, 10) ?? ""]))}>Download</Btn>}
        {canPlan && outcomes.length > 0 && <Btn kind="primary" icon="new" onClick={() => show("new")}>Plan an action</Btn>}</BtnRow></div>
      <Records title="Action plans" rows={rows} rowKey={(r) => String(r.id)} name={(r) => r.action} none="No action plans yet" page={25} open={open} onOpen={show}
        cols={[{ head: K, cell: code, width: "9%" }, { head: "Action", cell: (r) => r.action, lead: true }, { head: "Who", cell: (r) => (name(r.owner_staff_id) ? <StaffName id={r.owner_staff_id} name={name(r.owner_staff_id)} /> : ""), width: "20%" }, { head: "By", cell: (r) => day(r.due_on), width: "14%" },
          { head: "Status", cell: (r) => (r.status === "done" ? <State kind="ok" word="Done" /> : <State kind="word" word={STATUS[r.status]} />), align: "c", width: "12%" }]} />
      <SidePanel open={open === "new" || !!now} onClose={() => setOpen(null)} title={now ? `${code(now)} action` : "Plan an action"}
        foot={now?.status === "open" ? <><Btn kind="primary" disabled={pending} onClick={() => close(now, "done")}>Done</Btn><Btn disabled={pending} onClick={() => close(now, "dropped")}>Drop it</Btn></> : !now && <Btn kind="primary" disabled={pending} onClick={plan}>{pending ? "Saving" : "Plan it"}</Btn>}>
        <div className="space-y-5">
          {msg && !msg.ok && !sure && <Note ok={false}>{msg.text}</Note>}
          {now ? <>
            <Facts facts={[["What will be done", now.action], ["Attained", `${lv(now.attained)}/${lv(now.target)}`], ["Who", name(now.owner_staff_id) && <StaffName key="w" id={now.owner_staff_id} name={name(now.owner_staff_id)} />], ["By", day(now.due_on)], ["Status", STATUS[now.status]], ["What happened", now.outcome], ["Closed", day(now.closed_at)]]} />
            {now.status === "open" && <Fld label="What happened" htmlFor="ap-end"><Input id="ap-end" value={ended} onChange={(e) => setEnded(e.target.value)} /></Fld>}
            {canDelete && <Btn kind="danger" disabled={pending} onClick={() => setSure(true)}>Remove</Btn>}
            <ConfirmDialog open={sure} onClose={() => setSure(false)} title="Remove this action plan?" confirm="Remove" busy={pending} error={msg && !msg.ok ? msg.text : null} onConfirm={() => run((async () => { const r = await deleteAction(now.id); if (r.ok) { setSure(false); setOpen(null); } return r; })(), "Removed.")} />
          </> : open === "new" && <>
            <Fld label={K} htmlFor="ap-o"><Select required id="ap-o" value={f.outcome} onChange={(e) => setF({ ...f, outcome: e.target.value })}><option value="">Choose</option>{outcomes.map((o) => <option key={o.id} value={o.id}>{o.code}{o.met === false ? " (below target)" : ""}</option>)}</Select></Fld>
            <Fld label="What will be done" htmlFor="ap-a"><Textarea required id="ap-a" rows={3} maxLength={1000} placeholder="Remedial classes on unit 2; more problem sets" value={f.action} onChange={(e) => setF({ ...f, action: e.target.value })} /></Fld>
            <PickOne label="Who" options={staff.map((s) => ({ value: String(s.id), label: s.name }))} value={f.owner} onChange={(owner) => setF({ ...f, owner })} />
            <Fld label="By" htmlFor="ap-d"><Input id="ap-d" type="date" value={f.due} onChange={(e) => setF({ ...f, due: e.target.value })} /></Fld>
          </>}
        </div>
      </SidePanel>
    </>
  );
}
