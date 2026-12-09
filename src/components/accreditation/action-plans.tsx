"use client";
import { useEffect, useState } from "react";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/field";
import { listActions, saveAction, deleteAction, staffList, type ActionRow } from "@/app/dashboard/accreditation/obe-actions";
import { saveCsv } from "@/components/accreditation/csv";
import { type Msg, Note, useRun, lv, th } from "@/components/accreditation/obe-ui";

export type Gap = { id: number; code: string; final: number | null; target: number; met: boolean | null };

// Targets and gaps (0490): for every CO / PO below its target, an action plan - what, who, by when, and the
// outcome when it is closed - the record NBA asks for under continuous improvement.
export function ActionPlans({ kind, outcomes, canPlan, canDelete, title }: { kind: "co" | "po"; outcomes: Gap[]; canPlan: boolean; canDelete: boolean; title: string }) {
  const [msg, setMsg] = useState<Msg>(null);
  const [rows, setRows] = useState<ActionRow[]>([]);
  const [staff, setStaff] = useState<{ id: number; name: string }[]>([]);
  const [form, setForm] = useState<{ outcome: string; action: string; owner: string; due: string }>({ outcome: "", action: "", owner: "", due: "" });
  const [closing, setClosing] = useState<Record<number, string>>({});
  const ids = outcomes.map((o) => o.id);
  const refresh = async () => {
    const r = await listActions(kind === "co" ? { co: ids } : { po: ids });
    if (r.ok) setRows(r.data); else setMsg({ ok: false, text: r.error });
  };
  const { pending, start, run } = useRun(refresh, setMsg);
  const idKey = ids.join(",");
  useEffect(() => { start(async () => { await refresh(); if (!staff.length) { const s = await staffList(); if (s.ok) setStaff(s.data); } }); }, [idKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const gaps = outcomes.filter((o) => o.met === false);
  const code = (r: ActionRow) => outcomes.find((o) => o.id === (kind === "co" ? r.co_id : r.po_id))?.code ?? "";
  const name = (id: number | null) => staff.find((s) => s.id === id)?.name ?? "";
  const add = () => {
    const o = outcomes.find((x) => String(x.id) === form.outcome);
    if (!o) { setMsg({ ok: false, text: `Choose the ${kind.toUpperCase()}.` }); return; }
    run((async () => {
      const r = await saveAction(null, { [kind === "co" ? "co_id" : "po_id"]: o.id, attained: o.final, target: o.target, action: form.action,
        owner_staff_id: form.owner ? Number(form.owner) : null, due_on: form.due || null });
      if (r.ok) setForm({ outcome: "", action: "", owner: "", due: "" });
      return r;
    })(), "Action planned.");
  };

  return (
    <Card>
      <CardHeader title={title} action={rows.length > 0 && <Button size="sm" variant="subtle" onClick={() => saveCsv(`Action plans - ${title}.csv`,
        ["Outcome", "Attained", "Target", "Action", "Who", "By", "Status", "Outcome of the action", "Closed on"],
        rows.map((r) => [code(r), r.attained ?? "", r.target ?? "", r.action, name(r.owner_staff_id), r.due_on ?? "", r.status, r.outcome ?? "", r.closed_at?.slice(0, 10) ?? ""]))}>Download CSV</Button>} />
      <CardBody className="space-y-3 text-[13px]">
        <Note msg={msg} />
        <p className="text-ink-500">{gaps.length ? `${gaps.length} ${kind.toUpperCase()}${gaps.length > 1 ? "s are" : " is"} below target: ${gaps.map((g) => `${g.code} (${lv(g.final)} of ${lv(g.target)})`).join(", ")}.` : "No outcome is below its target right now."}</p>
        {rows.length === 0 ? <p className="text-ink-500">No action plans yet.</p> :
          <div className="overflow-x-auto"><table className="w-full"><thead><tr className="text-ink-500"><th className={th}>{kind.toUpperCase()}</th><th className={th}>Gap</th><th className={th}>Action</th><th className={th}>Who</th><th className={th}>By</th><th className={th}>Status and outcome</th></tr></thead>
            <tbody>{rows.map((r) => <tr key={r.id} className="border-t border-hair align-top">
              <td className="py-1 pr-2 font-medium">{code(r)}</td><td className="tabular py-1 pr-2">{lv(r.attained)} / {lv(r.target)}</td>
              <td className="py-1 pr-2">{r.action}</td><td className="py-1 pr-2">{name(r.owner_staff_id) || "-"}</td><td className="py-1 pr-2 tabular">{r.due_on ?? "-"}</td>
              <td className="py-1">
                {r.status === "open" ? <div className="flex flex-wrap items-center gap-1">
                  <Input aria-label="Outcome of the action" className="h-7 min-w-[10rem] flex-1" placeholder="What happened" value={closing[r.id] ?? ""} onChange={(e) => setClosing({ ...closing, [r.id]: e.target.value })} />
                  <Button size="sm" variant="subtle" disabled={pending} onClick={() => run(saveAction(r.id, { status: "done", outcome: closing[r.id] ?? "", action: r.action, owner_staff_id: r.owner_staff_id, due_on: r.due_on }), "Closed.")}>Done</Button>
                  <Button size="sm" variant="ghost" disabled={pending} onClick={() => run(saveAction(r.id, { status: "dropped", outcome: closing[r.id] ?? "", action: r.action, owner_staff_id: r.owner_staff_id, due_on: r.due_on }), "Dropped.")}>Drop</Button>
                </div> : <span>{r.status}{r.outcome ? `: ${r.outcome}` : ""}</span>}
                {canDelete && <button type="button" className="ml-2 text-[12px] text-down hover:underline" onClick={() => { if (confirm("Remove this action plan?")) run(deleteAction(r.id), "Removed."); }}>Remove</button>}
              </td></tr>)}</tbody></table></div>}
        {canPlan && outcomes.length > 0 && <div className="flex flex-wrap items-end gap-2 border-t border-hair pt-3">
          <label>{kind.toUpperCase()}<Select required className="mt-1" value={form.outcome} onChange={(e) => setForm({ ...form, outcome: e.target.value })}><option value="">-</option>
            {outcomes.map((o) => <option key={o.id} value={o.id}>{o.code}{o.met === false ? " (below target)" : ""}</option>)}</Select></label>
          <label className="min-w-[14rem] flex-1">What will be done<Input required className="mt-1" value={form.action} maxLength={1000} placeholder="Remedial classes on unit 2; more problem sets" onChange={(e) => setForm({ ...form, action: e.target.value })} /></label>
          <label>Who<Select className="mt-1 max-w-[12rem]" value={form.owner} onChange={(e) => setForm({ ...form, owner: e.target.value })}><option value="">-</option>{staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select></label>
          <label>By<Input className="mt-1" type="date" value={form.due} onChange={(e) => setForm({ ...form, due: e.target.value })} /></label>
          <Button size="sm" disabled={pending} onClick={add}>Plan action</Button>
        </div>}
      </CardBody>
    </Card>
  );
}
