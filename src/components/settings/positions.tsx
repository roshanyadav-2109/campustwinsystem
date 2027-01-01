"use client";
// Roles and positions (colleges and universities). Four parts: who holds which position (a vacant one stands in the same table), the
// institution from the top down, the titles with what each may do, and what changed. The rules are the database's (0272): this screen
// only hides what a person cannot give.
import { useState } from "react";
import { Btn } from "@/ui/parts";
import { Field, Input, Select } from "@/components/ui/field";
import { Checkbox, Choices, ConfirmDialog, Icon } from "@/ui/kit";
import { FactBlocks, Facts, None, PanelButton, Records, useClosePanel, type RecordRow } from "@/components/student/record-list";
import { day, Line, Notice, State, useAct } from "@/components/student/records";
import { addUsualTitles, assignPosition, createExamCellLogin, endPosition, positionHistory, saveTitle, saveUnit, setDepartmentUnit, setRegistrarAccreditation, setUnitParent, transferPosition } from "@/app/dashboard/settings/positions/actions";
import { downloadPdf } from "@/lib/pdf";
import { LiveSwitch, PanelForm, SettingRow, SettingRows, SettingsHead, Views } from "./kit";
import { StaffName } from "@/ui/student-name";

export type TitleRow = { id: number; name: string; access_type: string; scope_level: string; active: boolean; sort: number };
export type UnitRow = { id: number; code: string; name: string; kind: string; parent_id?: number | null };
export type PositionRow = { id: number; staff_id: number; title_id: number; unit_id: number | null; department_id: number | null; programme_id: number | null; starts_on: string; ends_on: string | null; acting: boolean };
export type Chart = {
  units: { id: number; parent_id: number | null; name: string; kind: string; code: string }[];
  departments: { id: number; unit_id: number | null; name: string; code: string }[];
  programmes: { id: number; department_id: number | null; name: string }[];
  titles: { id: number; name: string; type: string; level: string; sort: number }[];
  positions: { id: number; title_id: number; title: string; type: string; level: string; sort: number; staff_id: number; holder: string; acting: boolean; since: string; until: string | null;
    unit_id: number | null; department_id: number | null; programme_id: number | null; elsewhere: boolean }[];
};
export type ExamCellInfo = { higher_ed: boolean; can_create: boolean; domains: string[]; accounts: { staff_id: number; name: string; email: string | null; signed_in: boolean }[] };
export type LogRow = { at: string; action: string; detail: string; staff: { id?: number; full_name: string } | null; by: { id?: number; full_name: string } | null };
type Person = { id: number; name: string };
type Department = { id: number; code: string; name: string; unit_id: number | null };
type Act = ReturnType<typeof useAct>;
type Place = { unitId: number | null; departmentId: number | null; programmeId: number | null };

// What each kind of role will be able to do (access follows the type, never the name).
const TYPE_LABEL: Record<string, string> = {
  governing: "Governing (view only)", head: "Head of institution", deputy_head: "Deputy head", registrar: "Registrar / administration",
  finance_head: "Finance head", student_affairs: "Student affairs", exams_head: "Examinations head", exams_deputy: "Exam deputy",
  exams_staff: "Exam section staff", confidential: "Exam confidential section", evaluator: "Evaluator", moderator: "Moderator / scrutiniser",
  exam_centre: "Exam-centre staff", revaluation: "Revaluation", dean: "Dean", dept_head: "Department head", programme_coord: "Programme coordinator",
  faculty: "Faculty", advisor: "Advisor / mentor", office_staff: "Office staff", service: "Service (hostel, library...)", transport_head: "Transport in-charge",
  librarian: "Librarian", erp_coordinator: "IT coordinator (CampusTwin setup)", accreditation: "Accreditation / IQAC",
};
// who may give which kind of position (0272): Head and Founder/Management stay with the head; the IT coordinator title with the head
// (or the office, with none); everything else the IT coordinator.
export type Grant = { head: boolean; erp: boolean; others: boolean };
const grantable = (type: string | undefined, g: Grant) => (type === "governing" || type === "head" ? g.head : type === "erp_coordinator" ? g.erp : g.others);
const LEVEL_LABEL: Record<string, string> = { university: "Whole university", campus: "This campus / college", faculty: "A faculty or school", department: "A department", programme: "A programme" };
const KIND_LABEL: Record<string, string> = { faculty: "Faculty", school: "School", institute: "Institute", centre: "Centre" };
const today = () => new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
// the order people expect to read a chart in
const RANK: Record<string, number> = { governing: 0, head: 1, deputy_head: 2, registrar: 3, exams_head: 4, finance_head: 5, student_affairs: 6, dean: 7, dept_head: 8, programme_coord: 9 };
const TOP = ["governing", "head", "deputy_head", "registrar", "exams_head", "finance_head", "student_affairs", "dean"];

export function PositionsPage({ note, titles, units, departments, programmes, staff, positions, chart, log, examCell, canGive, canTransfer, grant, canTitles, registrar }: {
  /** who does this here, when it is not the person looking */ note: string | null;
  titles: TitleRow[]; units: UnitRow[]; departments: Department[]; programmes: { id: number; code: string; name: string }[]; staff: Person[]; positions: PositionRow[]; chart: Chart; log: LogRow[];
  examCell: ExamCellInfo | null; canGive: boolean; canTransfer: boolean; grant: Grant; canTitles: boolean; registrar: { on: boolean; canEdit: boolean; note: string | null };
}) {
  const act = useAct();
  const exam = examCell?.higher_ed ? examCell : null;
  return (
    <div>
      <SettingsHead title="Roles and positions" actions={canGive && titles.length > 0 && <PanelButton label="Give a position" icon="plus"><GiveForm act={act} {...{ titles, units, departments, programmes, staff, grant }} /></PanelButton>} />
      {note && <Line>{note}</Line>}
      <Views label="Roles and positions" items={[
        { id: "people", label: "Who holds what", body: <Posts act={act} {...{ titles, units, departments, programmes, staff, positions, chart, grant, canGive, canTransfer }} /> },
        { id: "chart", label: "Faculties and departments", body: <Places act={act} {...{ units, departments, chart, canEdit: canTitles }} /> },
        { id: "titles", label: "Titles", body: <Titles act={act} titles={titles} canEdit={canTitles} /> },
        { id: "offices", label: exam ? "Exam cell and accreditation" : "Accreditation", body: <>
          {exam && <ExamCell info={exam} act={act} />}
          <SettingRows title="Accreditation, NAAC and IQAC">
            <SettingRow label="The Registrar handles accreditation" help={registrar.note ?? "Every Registrar opens the Accreditation page, without a separate IQAC title."}>
              <LiveSwitch checked={registrar.on} disabled={!registrar.canEdit} label="The Registrar handles accreditation" save={setRegistrarAccreditation}
                askOff={{ title: "Take accreditation away from the Registrar?", text: "Registrars will no longer open the Accreditation page. Only people with an IQAC title will.", confirm: "Turn off" }} />
            </SettingRow>
          </SettingRows>
        </> },
        { id: "history", label: "Changes", body: <History staff={staff} log={log} /> },
      ]} />
      <Notice said={act.said} onClose={act.hush} />
    </div>
  );
}

// ------------------------------------------------------------------ giving a position
function StaffSelect({ id, label, staff, value, onChange }: { id: string; label: string; staff: Person[]; value: number; onChange: (id: number) => void }) {
  return <Field label={label} htmlFor={id}><Select id={id} required value={value || ""} onChange={(e) => onChange(Number(e.target.value) || 0)}><option value="">Choose a person</option>{staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select></Field>;
}
function GiveForm({ act, titles, units, departments, programmes, staff, grant }: { act: Act; titles: TitleRow[]; units: UnitRow[]; departments: Department[]; programmes: { id: number; name: string }[]; staff: Person[]; grant: Grant }) {
  const close = useClosePanel();
  const [who, setWho] = useState(0);
  const [titleId, setTitleId] = useState(0);
  const [place, setPlace] = useState(0);
  const [from, setFrom] = useState(today());
  const [to, setTo] = useState("");
  const [acting, setActing] = useState(false);
  const title = titles.find((t) => t.id === titleId), level = title?.scope_level ?? "";
  const places: Person[] = level === "faculty" ? units : level === "department" ? departments : level === "programme" ? programmes : [];
  return (
    <PanelForm act={act} save="Give position" ready={!!who && !!titleId && !!from} onSave={() => act.run(() => assignPosition({ staffId: who, titleId, from, to, acting,
      unitId: level === "faculty" ? place || null : null, departmentId: level === "department" ? place || null : null, programmeId: level === "programme" ? place || null : null }), close)}>
      <StaffSelect id="give-who" label="Person" staff={staff} value={who} onChange={setWho} />
      <Field label="Position" htmlFor="give-title">
        <Select id="give-title" required value={titleId || ""} onChange={(e) => { setTitleId(Number(e.target.value) || 0); setPlace(0); }}><option value="">Choose a position</option>{titles.filter((t) => t.active && grantable(t.access_type, grant)).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</Select>
      </Field>
      {["faculty", "department", "programme"].includes(level) && (
        <Field label={level === "faculty" ? "Which faculty or school" : level === "department" ? "Which department" : "Which programme"} htmlFor="give-where">
          <Select id="give-where" value={place || ""} onChange={(e) => setPlace(Number(e.target.value) || 0)}><option value="">{level === "faculty" && units.length === 0 ? "This college (its one faculty)" : "Choose"}</option>{places.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select>
        </Field>
      )}
      <div className="grid grid-cols-2 gap-3">
        <Field label="From" htmlFor="give-from"><Input id="give-from" required type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="Until, if known" htmlFor="give-to"><Input id="give-to" type="date" min={from || undefined} value={to} onChange={(e) => setTo(e.target.value)} /></Field>
      </div>
      <Checkbox label="Acting, or in charge for a while" checked={acting} onChange={(e) => setActing(e.target.checked)} />
    </PanelForm>
  );
}

// ------------------------------------------------------------------ who holds what
function Posts({ act, titles, units, departments, programmes, staff, positions, chart, grant, canGive, canTransfer }: {
  act: Act; titles: TitleRow[]; units: UnitRow[]; departments: Department[]; programmes: { id: number; name: string }[]; staff: Person[]; positions: PositionRow[]; chart: Chart; grant: Grant; canGive: boolean; canTransfer: boolean;
}) {
  const t0 = today();
  const titleOf = new Map(titles.map((t) => [t.id, t])), nameOf = new Map(staff.map((s) => [s.id, s.name]));
  const where = (p: { unit_id: number | null; department_id: number | null; programme_id: number | null }) => (p.unit_id ? units.find((u) => u.id === p.unit_id)?.name : p.department_id ? departments.find((d) => d.id === p.department_id)?.name : p.programme_id ? programmes.find((g) => g.id === p.programme_id)?.name : null) ?? "";
  type Post = { key: string; title: string; type: string; where: string; who: string; whoId?: number; sort: number; since: string; state: "now" | "vacant" | "ended"; body: React.ReactNode };
  const list: Post[] = positions.map((p) => {
    const t = titleOf.get(p.title_id), ended = !!p.ends_on && p.ends_on < t0, who = nameOf.get(p.staff_id) ?? "", at = chart.positions.find((c) => c.id === p.id);
    return { key: `p${p.id}`, title: `${p.acting ? "Acting " : ""}${t?.name ?? ""}`, type: t?.access_type ?? "", where: where(p), who, whoId: p.staff_id, sort: t?.sort ?? 0, since: `${day(p.starts_on)}${p.ends_on ? ` to ${day(p.ends_on)}` : ""}`, state: ended ? "ended" : "now",
      body: <PostPanel act={act} post={p} staff={staff} who={who} title={t?.name ?? "this position"} facts={[["Person", who && <StaffName key="p" id={p.staff_id} name={who} />], ["Where", where(p) || "Whole institution"], ["Can do", t ? TYPE_LABEL[t.access_type] : ""], ["From", day(p.starts_on)], ["Until", day(p.ends_on)]]}
        canMove={!ended && canTransfer && !!at && !at.elsewhere} canEnd={!ended && canGive && grantable(t?.access_type, grant)} /> };
  });
  // held at the university over this campus: shown, never changed here
  for (const c of chart.positions.filter((x) => x.elsewhere && !positions.some((p) => p.id === x.id))) list.push({ key: `e${c.id}`, title: `${c.acting ? "Acting " : ""}${c.title}`, type: c.type, where: "Whole university", who: c.holder, whoId: c.staff_id, sort: c.sort, since: day(c.since), state: "now",
    body: <Facts facts={[["Person", <StaffName key="p" id={c.staff_id} name={c.holder} />], ["Where", "Whole university"], ["Can do", TYPE_LABEL[c.type]], ["From", day(c.since)], ["Until", day(c.until)]]} /> });
  // positions the chart expects and nobody holds
  const first = (type: string, level: string) => (chart.titles ?? []).filter((t) => t.type === type && t.level === level).sort((a, b) => a.sort - b.sort)[0];
  const vacant = (t: Chart["titles"][number], at: Place, place: string, may: boolean) => list.push({ key: `v${t.id}-${at.unitId ?? 0}-${at.departmentId ?? 0}`, title: t.name, type: t.type, where: place, who: "", sort: t.sort, since: "", state: "vacant",
    body: may ? <VacantForm act={act} staff={staff} titleId={t.id} at={at} title={t.name} where={place} /> : <Facts facts={[["Where", place || "Whole institution"], ["Person", "Nobody yet"]]} /> });
  const dean = first("dean", "faculty"), hod = first("dept_head", "department");
  const top = chart.positions.filter((p) => !p.unit_id && !p.department_id && !p.programme_id && TOP.includes(p.type));
  (chart.titles ?? []).filter((t) => ["head", "registrar", "exams_head"].includes(t.type) && ["campus", "university"].includes(t.level) && !top.some((p) => p.type === t.type)).filter((t, i, all) => all.findIndex((x) => x.type === t.type) === i)
    .forEach((t) => vacant(t, { unitId: null, departmentId: null, programmeId: null }, "", canTransfer && t.level === "campus"));
  if (dean) chart.units.filter((u) => !chart.positions.some((p) => p.unit_id === u.id && p.type === "dean")).forEach((u) => vacant(dean, { unitId: u.id, departmentId: null, programmeId: null }, u.name, canTransfer));
  if (hod) chart.departments.filter((d) => !chart.positions.some((p) => p.department_id === d.id && p.type === "dept_head")).forEach((d) => vacant(hod, { unitId: null, departmentId: d.id, programmeId: null }, d.name, canTransfer));
  list.sort((a, b) => (RANK[a.type] ?? 20) - (RANK[b.type] ?? 20) || a.sort - b.sort || a.where.localeCompare(b.where));
  const rows: RecordRow[] = list.map((p) => ({ id: p.key, name: p.title, find: `${p.who} ${p.where}`, tags: { show: p.state === "vacant" ? "now|vacant" : p.state },
    cells: [p.title, p.where, p.state === "vacant" ? <State key="v" kind="act" word="Vacant" /> : p.who && <StaffName key="p" id={p.whoId} name={p.who} />, p.since], body: p.body }));
  return <Records label="Who holds which position" search="Person, position or place" size={40} none="Nobody holds a position yet." onOpen={() => act.setProblem(null)} rows={rows}
    filters={[{ key: "show", label: "Show", start: "now", options: [{ value: "now", label: "Now" }, { value: "vacant", label: "Vacant" }, { value: "ended", label: "Ended" }] }]}
    columns={[{ label: "Position", width: "28%" }, { label: "Where" }, { label: "Person" }, { label: "Since", wide: true }]} />;
}

function VacantForm({ act, staff, titleId, at, title, where }: { act: Act; staff: Person[]; titleId: number; at: Place; title: string; where: string }) {
  const [to, setTo] = useState(0);
  const close = useClosePanel();
  return (
    <>
      <Facts facts={[["Where", where || "Whole institution"], ["Person", "Nobody yet"]]} />
      <PanelForm act={act} save="Give position" ready={!!to} onSave={() => act.run(() => assignPosition({ staffId: to, titleId, ...at, from: today(), to: "", acting: false }), close, `${title} given from today`)}>
        <StaffSelect id={`vacant-${titleId}`} label="Give it to, from today" staff={staff} value={to} onChange={setTo} />
      </PanelForm>
    </>
  );
}

type Job = "move" | "cover" | "end";
function PostPanel({ act, post, staff, who, title, facts, canMove, canEnd }: { act: Act; post: PositionRow; staff: Person[]; who: string; title: string; facts: [string, React.ReactNode][]; canMove: boolean; canEnd: boolean }) {
  const jobs = [canMove && { value: "move", label: "Hand over" }, canMove && !post.acting && { value: "cover", label: "Acting cover" }, canEnd && { value: "end", label: "End it" }].filter((x) => !!x);
  const [job, setJob] = useState<Job | "">("");
  const [to, setTo] = useState(0);
  const [on, setOn] = useState(today());
  const [until, setUntil] = useState("");
  const [asking, setAsking] = useState(false);
  const close = useClosePanel();
  const others = staff.filter((s) => s.id !== post.staff_id);
  return (
    <>
      <Facts facts={facts} />
      {jobs.length > 0 && <section className="space-y-4"><h3 className="t-h2">Change who holds it</h3><Choices label="What to do" options={jobs} value={job} onChange={([v]) => { act.setProblem(null); setJob(v as Job); }} /></section>}
      {job === "move" && (
        <PanelForm act={act} save="Hand over" ready={!!to && !!on} onSave={() => act.run(() => transferPosition(post.id, to, on), close)}>
          <StaffSelect id="move-who" label="New holder" staff={others} value={to} onChange={setTo} />
          <Field label="From" htmlFor="move-on" hint={`${who} holds it until the day before.`}><Input id="move-on" required type="date" value={on} onChange={(e) => setOn(e.target.value)} /></Field>
        </PanelForm>
      )}
      {job === "cover" && (
        <PanelForm act={act} save="Set cover" ready={!!to && !!until} onSave={() => act.run(() => assignPosition({ staffId: to, titleId: post.title_id, unitId: post.unit_id, departmentId: post.department_id, programmeId: post.programme_id, from: on, to: until, acting: true }), close, `Cover set. ${who} keeps the position.`)}>
          <StaffSelect id="cover-who" label="Covered by" staff={others} value={to} onChange={setTo} />
          <div className="grid grid-cols-2 gap-3">
            <Field label="From" htmlFor="cover-on"><Input id="cover-on" type="date" value={on} onChange={(e) => setOn(e.target.value)} /></Field>
            <Field label="Until" htmlFor="cover-until"><Input id="cover-until" required type="date" min={on || undefined} value={until} onChange={(e) => setUntil(e.target.value)} /></Field>
          </div>
        </PanelForm>
      )}
      {job === "end" && <Btn kind="primary" disabled={act.pending} onClick={() => setAsking(true)}>End from today</Btn>}
      <ConfirmDialog open={asking} onClose={() => setAsking(false)} title={`End ${title} for ${who}?`} confirm="End from today" busy={act.pending} error={act.problem} onConfirm={() => act.run(() => endPosition(post.id), () => { setAsking(false); close(); })}>
        {who} loses what this position opens.
      </ConfirmDialog>
    </>
  );
}

// ------------------------------------------------------------------ the institution from the top down
function Places({ act, units, departments, chart, canEdit }: { act: Act; units: UnitRow[]; departments: Department[]; chart: Chart; canEdit: boolean }) {
  const held = (f: (p: Chart["positions"][number]) => boolean) => chart.positions.filter(f).map((p) => ({ title: p.title, id: p.staff_id, who: `${p.holder}${p.acting ? " (acting)" : ""}` }));
  const named = (x: { id: number; who: string }) => <StaffName key={x.id} id={x.id} name={x.who} size={24} />;
  const words = (l: { title: string; who: string }[]) => l.map((x) => `${x.title}: ${x.who}`).join("; ");
  const rows: RecordRow[] = [];
  const pad = (depth: number, name: string) => <span style={{ paddingLeft: depth * 20 }}>{name}</span>;
  const dept = (d: Department, depth: number) => {
    const here = held((p) => p.department_id === d.id && !p.programme_id);
    const progs = chart.programmes.filter((g) => g.department_id === d.id).map((g) => [g.name, words(held((p) => p.programme_id === g.id))] as const).filter(([, h]) => h);
    rows.push({ id: `d${d.id}`, name: d.name, find: d.code, cells: [pad(depth, d.name), "Department", d.code, words(here)], body: (
      <>
        <Facts facts={[["Code", d.code], ...here.map((x) => [x.title, named(x)] as [string, React.ReactNode]), ...progs.map(([n, h]) => [n, h] as [string, string])]} />
        <Under act={act} id={`dep-${d.id}`} label="Belongs to" none="No faculty" value={d.unit_id} options={units} canEdit={canEdit} save={(v) => setDepartmentUnit(d.id, v)} />
      </>
    ) });
  };
  const unit = (u: UnitRow, depth: number) => {
    const here = held((p) => p.unit_id === u.id);
    rows.push({ id: `u${u.id}`, name: u.name, find: u.code, cells: [pad(depth, u.name), KIND_LABEL[u.kind] ?? u.kind, u.code, words(here)], body: (
      <>
        <Facts facts={[["Kind", KIND_LABEL[u.kind] ?? u.kind], ["Code", u.code], ...here.map((x) => [x.title, named(x)] as [string, React.ReactNode])]} />
        <Under act={act} id={`unit-${u.id}`} label="Belongs to" none="Directly under the institution" value={u.parent_id ?? null} options={units.filter((x) => x.id !== u.id)} canEdit={canEdit} save={(v) => setUnitParent(u.id, v)} />
      </>
    ) });
    if (depth < 19) units.filter((c) => c.parent_id === u.id).forEach((c) => unit(c, depth + 1));
    departments.filter((d) => d.unit_id === u.id).forEach((d) => dept(d, depth + 1));
  };
  units.filter((u) => !u.parent_id).forEach((u) => unit(u, 0));
  departments.filter((d) => !d.unit_id).forEach((d) => dept(d, 0));
  const top = held((p) => !p.unit_id && !p.department_id && !p.programme_id && TOP.includes(p.type));
  // the chart as a document: every place from the top down, with who holds each position
  const print = () => {
    const lines: string[] = top.length ? [words(top), ""] : [];
    const pDept = (d: Chart["departments"][number], pad: string) => {
      const h = words(held((p) => p.department_id === d.id && !p.programme_id));
      lines.push(`${pad}${d.name}${h ? ` - ${h}` : ""}`);
      for (const g of chart.programmes.filter((x) => x.department_id === d.id)) { const hg = words(held((p) => p.programme_id === g.id)); if (hg) lines.push(`${pad}    ${g.name} - ${hg}`); }
    };
    const pUnit = (u: Chart["units"][number], depth: number) => {
      const pad = "    ".repeat(depth), h = words(held((p) => p.unit_id === u.id));
      lines.push(`${pad}${u.name}${h ? ` - ${h}` : ""}`);
      if (depth < 19) chart.units.filter((c) => c.parent_id === u.id).forEach((c) => pUnit(c, depth + 1));
      chart.departments.filter((d) => d.unit_id === u.id).forEach((d) => pDept(d, pad + "    "));
    };
    chart.units.filter((u) => !u.parent_id).forEach((u) => pUnit(u, 0));
    chart.departments.filter((d) => !d.unit_id).forEach((d) => pDept(d, ""));
    act.make(() => downloadPdf({ filename: "Organisation chart", title: "Organisation chart", meta: [new Date().toISOString().slice(0, 10).split("-").reverse().join("/")], blocks: [{ kind: "text", lines }] }).then(() => undefined));
  };
  return (
    <>
      {top.length > 0 && <FactBlocks facts={top.slice(0, 4).map((x) => [x.title, x.who])} />}
      <Records label="Faculties and departments" search="Name or code" size={60} none="No faculties or departments yet" onOpen={() => act.setProblem(null)}
        right={<><Btn size={28} icon="printer" disabled={act.pending} onClick={print}>Print the chart</Btn>{canEdit && <PanelButton label="Add faculty or school" icon="plus" kind="secondary" size={28}><UnitForm act={act} /></PanelButton>}</>}
        columns={[{ label: "Name", width: "34%" }, { label: "Kind" }, { label: "Code" }, { label: "Led by" }]} rows={rows} />
    </>
  );
}
function Under({ act, id, label, none, value, options, canEdit, save }: { act: Act; id: string; label: string; none: string; value: number | null; options: Person[]; canEdit: boolean; save: (v: number | null) => Promise<{ ok: boolean; message?: string; error?: string }> }) {
  const [v, setV] = useState(value ?? 0);
  if (!canEdit) return null;
  return (
    <PanelForm act={act} save="Save" ready={v !== (value ?? 0)} onSave={() => act.run(() => save(v || null))}>
      <Field label={label} htmlFor={id} hint="A Dean or Director covers everything below."><Select id={id} value={v || ""} onChange={(e) => setV(Number(e.target.value) || 0)}><option value="">{none}</option>{options.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select></Field>
    </PanelForm>
  );
}
function UnitForm({ act }: { act: Act }) {
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [kind, setKind] = useState("faculty");
  const close = useClosePanel();
  return (
    <PanelForm act={act} save="Add" ready={!!code.trim() && name.trim().length > 1} onSave={() => act.run(() => saveUnit({ code, name, kind }), close, `${name.trim()} added`)}>
      <Choices label="Kind" options={Object.entries(KIND_LABEL).map(([value, label]) => ({ value, label }))} value={kind} onChange={([v]) => setKind(v)} />
      <Field label="Name" htmlFor="unit-name"><Input id="unit-name" required placeholder="Faculty of Science" value={name} onChange={(e) => setName(e.target.value)} /></Field>
      <Field label="Short code" htmlFor="unit-code"><Input id="unit-code" required placeholder="SCI" maxLength={12} value={code} onChange={(e) => setCode(e.target.value)} /></Field>
    </PanelForm>
  );
}

// ------------------------------------------------------------------ titles
function Titles({ act, titles, canEdit }: { act: Act; titles: TitleRow[]; canEdit: boolean }) {
  if (!titles.length && canEdit) return (
    <div className="exam-step">
      <p>Start from the usual titles for your institution. You can rename any of them.</p>
      <div className="exam-step-end"><Btn kind="primary" disabled={act.pending} onClick={() => act.run(() => addUsualTitles())}>Add the usual titles</Btn><PanelButton label="Add one title" kind="secondary"><TitleForm act={act} t={null} /></PanelButton></div>
      {act.problem && <p role="alert" className="kc-warn mt-3"><Icon name="warning-circle" size={18} />{act.problem}</p>}
    </div>
  );
  return (
    <Records label="Titles" search="Find a title" size={60} none="No titles yet." onOpen={() => act.setProblem(null)} right={canEdit && <PanelButton label="Add title" icon="plus" kind="secondary" size={28}><TitleForm act={act} t={null} /></PanelButton>}
      columns={[{ label: "Title", width: "32%" }, { label: "Can do the work of" }, { label: "Applies to" }, { label: "In use", align: "center" }]}
      rows={titles.map((t) => ({ id: t.id, name: t.name, find: TYPE_LABEL[t.access_type], cells: [t.name, TYPE_LABEL[t.access_type] ?? t.access_type, LEVEL_LABEL[t.scope_level] ?? t.scope_level, t.active ? <State key="a" kind="ok" word="In use" /> : "No"],
        body: canEdit ? <TitleForm act={act} t={t} /> : <Facts facts={[["Can do the work of", TYPE_LABEL[t.access_type]], ["Applies to", LEVEL_LABEL[t.scope_level]], ["In use", t.active ? "Yes" : "No"]]} /> }))} />
  );
}
function TitleForm({ act, t }: { act: Act; t: TitleRow | null }) {
  const [name, setName] = useState(t?.name ?? "");
  const [type, setType] = useState(t?.access_type ?? "dept_head");
  const [level, setLevel] = useState(t?.scope_level ?? "department");
  const [active, setActive] = useState(t?.active ?? true);
  const close = useClosePanel();
  const dirty = !t || name !== t.name || type !== t.access_type || level !== t.scope_level || active !== t.active;
  return (
    <PanelForm act={act} save={t ? "Save" : "Add title"} ready={dirty && name.trim().length > 1} onSave={() => act.run(() => saveTitle({ id: t?.id, name, accessType: type, scopeLevel: level, active }), t ? undefined : close)}>
      <Field label="Title" htmlFor="title-name" hint="Any name your institution uses."><Input id="title-name" required placeholder="Dean of Research" value={name} onChange={(e) => setName(e.target.value)} /></Field>
      <Field label="Can do the work of" htmlFor="title-type" hint="This decides which pages the person opens."><Select id="title-type" required value={type} onChange={(e) => setType(e.target.value)}>{Object.entries(TYPE_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
      <Field label="Applies to" htmlFor="title-level"><Select id="title-level" required value={level} onChange={(e) => setLevel(e.target.value)}>{Object.entries(LEVEL_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
      {t && <Checkbox label="In use" help="A title not in use can no longer be given." checked={active} onChange={(e) => setActive(e.target.checked)} />}
    </PanelForm>
  );
}

// ------------------------------------------------------------------ the exam cell's own login
function ExamCell({ info, act }: { info: ExamCellInfo; act: Act }) {
  const add = info.can_create && info.domains.length > 0;
  return (
    <section className="mb-9">
      <div className="mb-3 flex min-h-11 flex-wrap items-center gap-3"><h2 className="t-h2 mr-auto">Exam cell login</h2>
        {add && <PanelButton label={info.accounts.length ? "Add another login" : "Create the login"} icon="plus" kind="secondary"><ExamCellForm info={info} act={act} /></PanelButton>}</div>
      {info.accounts.length === 0 ? <None art="no-exams">{info.can_create && !info.domains.length ? <>The exam cell needs a login on your own email address. First add your <a className="underline underline-offset-2" href="/dashboard/settings/official-email">official email domain</a>.</> : "No exam cell login yet"}</None> : (
        <table className="kc-table w-full text-left"><thead><tr><th scope="col">Name</th><th scope="col">Email</th><th scope="col">Signed in before</th></tr></thead>
          <tbody>{info.accounts.map((a) => <tr key={a.staff_id}><th scope="row"><StaffName id={a.staff_id} name={a.name} /></th><td>{a.email}</td><td className="whitespace-nowrap">{a.signed_in ? "Yes" : "Not yet"}</td></tr>)}</tbody></table>
      )}
    </section>
  );
}
function ExamCellForm({ info, act }: { info: ExamCellInfo; act: Act }) {
  const domain = info.domains.find((d) => !d.includes("@")); // the list may also hold complete addresses (1162)
  const [email, setEmail] = useState(domain ? `examcell@${domain}` : "");
  const [name, setName] = useState("Exam Cell");
  const close = useClosePanel();
  return (
    <PanelForm act={act} save="Create login" ready={!!email.trim() && !!name.trim()} onSave={() => act.run(() => createExamCellLogin(email, name), close)}>
      <p>Papers, hall tickets, seating, scripts, marks and results are done from this login. The head and the office see published results only.</p>
      <Field label="Email" htmlFor="ec-email"><Input id="ec-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder={domain ? `examcell@${domain}` : "examcell.college@gmail.com"} /></Field>
      <Field label="Name shown" htmlFor="ec-name"><Input id="ec-name" required value={name} onChange={(e) => setName(e.target.value)} /></Field>
    </PanelForm>
  );
}

// ------------------------------------------------------------------ what changed, and one person's positions over time
function History({ staff, log }: { staff: Person[]; log: LogRow[] }) {
  const [who, setWho] = useState(0);
  const [past, setPast] = useState<Awaited<ReturnType<typeof positionHistory>> | null>(null);
  const [failed, setFailed] = useState(false);
  const read = async (id: number) => { setWho(id); setPast(null); setFailed(false); if (!id) return; try { setPast(await positionHistory(id)); } catch { setFailed(true); } };
  return (
    <>
      <div className="mb-6 max-w-sm"><Field label="Everything one person has held" htmlFor="history-who"><Select id="history-who" value={who || ""} onChange={(e) => void read(Number(e.target.value) || 0)}><option value="">Choose a person</option>{staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select></Field></div>
      {who > 0 ? (failed ? <Line bad>Couldn&apos;t load this person. Choose them again.</Line> : past === null ? <p role="status">Loading</p> : past.length === 0 ? <None>No positions on record.</None> : (
        <div className="overflow-x-auto"><table className="kc-table w-full text-left"><thead><tr><th scope="col">Position</th><th scope="col">Where</th><th scope="col">From</th><th scope="col">Until</th></tr></thead>
          <tbody>{past.map((r) => <tr key={r.id}><th scope="row">{r.acting ? "Acting " : ""}{r.title?.name ?? "Position"}</th><td>{[r.programme?.name, r.department?.name, r.unit?.name].filter(Boolean).join(", ")}</td><td>{day(r.starts_on)}</td><td>{r.ends_on ? day(r.ends_on) : "Now"}</td></tr>)}</tbody></table></div>
      )) : log.length === 0 ? <None>No changes yet.</None> : (
        <div className="overflow-x-auto"><table className="kc-table w-full text-left"><thead><tr><th scope="col">Date</th><th scope="col">Person</th><th scope="col">What changed</th><th scope="col">Changed by</th></tr></thead>
          <tbody>{log.map((l, i) => <tr key={i}><th scope="row">{day(l.at)}</th><td>{l.staff && <StaffName id={l.staff.id} name={l.staff.full_name} />}</td><td>{l.action}: {l.detail}</td><td>{l.by && <StaffName id={l.by.id} name={l.by.full_name} />}</td></tr>)}</tbody></table></div>
      )}
    </>
  );
}
