"use client";
import { useEffect, useState } from "react";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/field";
import { savePo, deletePo } from "@/app/dashboard/accreditation/actions";
import { programmeObe, setTarget, type PoRow, type ProgCo, type MatrixCell } from "@/app/dashboard/accreditation/obe-actions";
import { saveCsv } from "@/components/accreditation/csv";
import { AttainmentCharts } from "@/components/accreditation/obe-charts";
import { Surveys } from "@/components/accreditation/surveys";
import { ActionPlans } from "@/components/accreditation/action-plans";
import { Met, Note, useRun, lv, th } from "@/components/accreditation/obe-ui";

type Opt = { id: number; label: string };
const SUB = [["po", "PO attainment"], ["sar", "NBA SAR data"], ["surveys", "Exit, alumni, employer surveys"], ["actions", "Action plans"]] as const;
type Sub = (typeof SUB)[number][0];

// NBA tab (0270 + 0490/0491): POs and PSOs with direct, indirect and final attainment against targets, the
// course-PO matrix and every course's CO attainment (the SAR tables), programme surveys and action plans.
export function ProgrammeObe({ programmes, canEdit, weight }: { programmes: Opt[]; canEdit: boolean; weight: number }) {
  const [prog, setProg] = useState(programmes[0]?.id ?? 0);
  const [sub, setSub] = useState<Sub>("po");
  const [d, setD] = useState<{ pos: PoRow[]; cos: ProgCo[]; matrix: MatrixCell[] } | null>(null);
  const [kind, setKind] = useState<"po" | "pso">("po"); const [code, setCode] = useState(""); const [stmt, setStmt] = useState("");
  const [targets, setTargets] = useState<Record<number, string>>({});
  const load = async (id = prog) => { const r = await programmeObe(id); if (r.ok) setD(r.data); else { setD(null); setMsg({ ok: false, text: r.error }); } };
  const { msg, setMsg, pending, start, run } = useRun(() => load());
  useEffect(() => { if (prog) start(() => load(prog)); }, [prog]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!programmes.length) return <p className="text-[13px] text-ink-500">No programmes yet. Add them in Settings → Programmes.</p>;
  const label = programmes.find((p) => p.id === prog)?.label ?? "Programme";
  const courses = d ? [...new Map(d.matrix.map((m) => [m.course_id, m])).values()] : [];
  const poCodes = d ? d.pos.map((p) => p.code) : [];

  return (
    <div className="space-y-4">
      <label className="block max-w-md text-[13px]">Programme<Select className="mt-1" value={prog} onChange={(e) => { setMsg(null); setTargets({}); setProg(Number(e.target.value)); }}>
        {programmes.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</Select></label>
      <Note msg={msg} />
      <div role="tablist" className="flex flex-wrap gap-1 border-b border-hair">
        {SUB.map(([k, l]) => <button key={k} role="tab" type="button" aria-selected={sub === k} onClick={() => setSub(k)}
          className={`-mb-px border-b-2 px-3 py-1.5 text-[13px] font-medium ${sub === k ? "border-ink-900 text-ink-900" : "border-transparent text-ink-500 hover:text-ink-900"}`}>{l}</button>)}
      </div>

      {sub === "po" && d && <Card>
        <CardHeader title="Programme outcomes and attainment" action={d.pos.length > 0 && <Button size="sm" variant="subtle" onClick={() => saveCsv(`PO attainment - ${label}.csv`,
          ["Type", "Code", "Statement", "COs mapped", "COs measured", "Direct (0-3)", "Indirect (0-3)", "Survey answers", `Final (${weight}/${100 - weight})`, "Target", "Met"],
          d.pos.map((p) => [p.kind.toUpperCase(), p.code, p.statement, p.mapped_cos, p.measured_cos, p.direct ?? "", p.indirect ?? "", p.answers, p.final ?? "", p.target, p.met == null ? "" : p.met ? "yes" : "no"]))}>Download CSV</Button>} />
        <CardBody className="space-y-3 text-[13px]">
          <p className="text-ink-500">Direct: the mapping-weighted average of the direct levels of the COs mapped to each PO. Indirect: programme-exit, alumni and employer surveys. Final = {weight}% direct + {100 - weight}% indirect (direct only until someone answers).</p>
          {d.pos.length === 0 ? <p className="text-ink-500">No programme outcomes yet. NBA programmes usually have 12 POs and 2 to 3 PSOs.</p> :
            <div className="overflow-x-auto"><table className="w-full"><thead><tr className="text-ink-500"><th className={th}>Code</th><th className={th}>Statement</th><th className={`${th} text-right`}>COs</th>
              <th className={`${th} text-right`}>Direct</th><th className={`${th} text-right`}>Indirect</th><th className={`${th} text-right`}>Final</th><th className={`${th} text-right`}>Target</th><th className={th}>Status</th><th /></tr></thead>
              <tbody>{d.pos.map((p) => <tr key={p.po_id} className="border-t border-hair align-top"><td className="py-1 pr-2 font-medium">{p.code}<span className="ml-1 text-[11px] text-ink-500">{p.kind.toUpperCase()}</span></td>
                <td className="py-1 pr-2">{p.statement}</td><td className="tabular py-1 pr-2 text-right">{p.measured_cos}/{p.mapped_cos}</td>
                <td className="tabular py-1 pr-2 text-right">{lv(p.direct)}</td><td className="tabular py-1 pr-2 text-right" title={`${p.answers} answers`}>{lv(p.indirect)}</td>
                <td className="tabular py-1 pr-2 text-right font-medium">{lv(p.final)}</td>
                <td className="py-1 pr-2 text-right">{canEdit ? <input aria-label={`Target for ${p.code}`} inputMode="decimal" className="w-12 rounded-sm border border-hair bg-transparent px-1 py-0.5 text-right tabular"
                  value={targets[p.po_id] ?? String(p.target)} onChange={(e) => setTargets({ ...targets, [p.po_id]: e.target.value })}
                  onBlur={() => { const v = targets[p.po_id]; if (v != null && v !== String(p.target)) run(setTarget("po", p.po_id, v.trim() === "" ? null : Number(v)), "Target saved."); }} /> : lv(p.target)}</td>
                <td className="py-1 pr-2"><Met met={p.met} />{p.open_actions > 0 && <span className="ml-1 text-ink-500">· {p.open_actions} open</span>}</td>
                <td className="py-1 text-right">{canEdit && <button type="button" className="text-[12px] text-down hover:underline" disabled={pending} onClick={() => run(deletePo(p.po_id))}>Remove</button>}</td></tr>)}</tbody></table></div>}
          {d.pos.length > 0 && <AttainmentCharts data={d.pos.map((p) => ({ code: p.code, attained: p.final, target: Number(p.target) }))} />}
          {canEdit && <div className="flex flex-wrap items-end gap-2">
            <label>Type<Select className="mt-1" value={kind} onChange={(e) => setKind(e.target.value as "po" | "pso")}><option value="po">PO</option><option value="pso">PSO</option></Select></label>
            <label className="w-24">Code<Input className="mt-1" value={code} maxLength={12} placeholder={kind === "po" ? "PO1" : "PSO1"} onChange={(e) => setCode(e.target.value)} /></label>
            <label className="min-w-[16rem] flex-1">Statement<Input className="mt-1" value={stmt} maxLength={600} onChange={(e) => setStmt(e.target.value)} /></label>
            <Button size="sm" disabled={pending} onClick={() => { run(savePo(prog, kind, code, stmt)); setCode(""); setStmt(""); }}>Add</Button>
          </div>}
        </CardBody>
      </Card>}

      {sub === "sar" && d && <>
        <Card>
          <CardHeader title="Course-PO matrix (programme level)" action={courses.length > 0 && <Button size="sm" variant="subtle" onClick={() => saveCsv(`NBA SAR course-PO matrix - ${label}.csv`,
            ["Semester", "Course", ...poCodes], courses.map((c) => [c.semester_no ?? "", `${c.course_code} ${c.course_name}`, ...d.pos.map((p) => d.matrix.find((m) => m.course_id === c.course_id && m.po_id === p.po_id)?.strength ?? "")]))}>Download CSV</Button>} />
          <CardBody className="space-y-2 text-[13px]">
            <p className="text-ink-500">Each cell is the average mapping strength (1 to 3) of the course&apos;s COs to the PO; blank is no mapping. For the SAR section on the correlation between courses and POs/PSOs (draft format, check against the current SAR template).</p>
            {courses.length === 0 ? <p className="text-ink-500">No CO-PO mapping yet.</p> :
              <div className="overflow-x-auto"><table className="text-[12.5px]"><thead><tr className="text-ink-500"><th className={th}>Sem</th><th className={th}>Course</th>{d.pos.map((p) => <th key={p.po_id} className="px-2 py-1 text-center font-medium" title={p.statement}>{p.code}</th>)}</tr></thead>
                <tbody>{courses.map((c) => <tr key={c.course_id} className="border-t border-hair"><td className="py-1 pr-2 tabular">{c.semester_no ?? ""}</td><td className="py-1 pr-2">{c.course_code}</td>
                  {d.pos.map((p) => <td key={p.po_id} className="tabular px-2 py-1 text-center">{lv(d.matrix.find((m) => m.course_id === c.course_id && m.po_id === p.po_id)?.strength ?? null).replace("-", "")}</td>)}</tr>)}</tbody></table></div>}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="CO attainment of all courses" action={d.cos.length > 0 && <Button size="sm" variant="subtle" onClick={() => saveCsv(`NBA SAR CO attainment - ${label}.csv`,
            ["Semester", "Course", "CO", "Statement", "Measured by", "Direct", "Indirect", "Final", "Target", "Met"],
            d.cos.map((c) => [c.semester_no ?? "", `${c.course_code} ${c.course_name}`, c.co_code, c.statement, c.measures, c.direct ?? "", c.indirect ?? "", c.final ?? "", c.target, c.met == null ? "" : c.met ? "yes" : "no"]))}>Download CSV</Button>} />
          <CardBody className="space-y-2 text-[13px]">
            <p className="text-ink-500">For the SAR section on attainment of course outcomes of all courses (draft format, check against the current SAR template). The CO-PO matrix of each course is on its Course outcomes page (Mapping and tags).</p>
            {d.cos.length === 0 ? <p className="text-ink-500">No course outcomes in this programme yet.</p> :
              <div className="overflow-x-auto"><table className="w-full text-[12.5px]"><thead><tr className="text-ink-500"><th className={th}>Sem</th><th className={th}>Course</th><th className={th}>CO</th><th className={`${th} text-right`}>Direct</th><th className={`${th} text-right`}>Indirect</th><th className={`${th} text-right`}>Final</th><th className={`${th} text-right`}>Target</th><th className={th}>Status</th></tr></thead>
                <tbody>{d.cos.map((c) => <tr key={c.co_id} className="border-t border-hair"><td className="py-1 pr-2 tabular">{c.semester_no ?? ""}</td><td className="py-1 pr-2">{c.course_code}</td><td className="py-1 pr-2" title={c.statement}>{c.co_code}</td>
                  <td className="tabular py-1 pr-2 text-right">{lv(c.direct)}</td><td className="tabular py-1 pr-2 text-right">{lv(c.indirect)}</td><td className="tabular py-1 pr-2 text-right">{lv(c.final)}</td>
                  <td className="tabular py-1 pr-2 text-right">{lv(c.target)}</td><td className="py-1"><Met met={c.met} /></td></tr>)}</tbody></table></div>}
          </CardBody>
        </Card>
        <p className="text-[12.5px] text-ink-500">PO/PSO attainment (PO attainment tab) and the actions taken on gaps (Action plans tab) complete the data-driven SAR sections. Narrative sections are written by the department.</p>
      </>}

      {sub === "surveys" && <Surveys scope={{ programme: prog }} />}
      {sub === "actions" && d && <ActionPlans key={prog} kind="po" title={`PO action plans - ${label}`} canPlan={canEdit} canDelete={canEdit}
        outcomes={d.pos.map((p) => ({ id: p.po_id, code: p.code, final: p.final, target: Number(p.target), met: p.met }))} />}
    </div>
  );
}
