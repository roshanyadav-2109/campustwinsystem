"use client";
import { StudentName } from "@/ui/student-name";
import { useState } from "react";
import { PickOne } from "@/components/lead/pick";
import { Facts, usePanelOpen } from "@/components/student/record-list";
import { Notice, Records, State, day, useAct } from "@/components/student/records";
import { Btn, Fld, Input, Note, Select } from "@/ui/parts";
import { Checkbox, SidePanel } from "@/ui/kit";
import { downloadPdf } from "@/lib/pdf";
import { transferMapping, decideTransferRequest, type MappingRow } from "@/app/dashboard/university/actions";

export type TransferRequestRow = { receiving_ok?: boolean | null; receiving_note?: string | null; detail?: { programme: string | null; register_no: string | null; courses: { from: string; credits: number; grade: string; to: string | null }[] } | null; id: number; status: string; reason: string | null; order_no: string | null; created_at: string; decided_at: string | null; from_school: number; to_school: number;
  student_id: number; student: { full_name: string; admission_no: string } | null };

const STATUS: Record<string, string> = { requested: "Waiting", approved: "Approved", declined: "Declined", rejected: "Declined", cancelled: "Cancelled", withdrawn: "Withdrawn", done: "Done" };

// Requests from campuses; central administration maps the courses, chooses the section and approves, with a transfer order.
export function TransferRequests({ rows, campuses, university }: { rows: TransferRequestRow[]; campuses: { id: number; name: string }[]; university: string }) {
  const [open, setOpen] = usePanelOpen<string>(null);
  const [data, setData] = useState<{ rows: MappingRow[]; courses: { id: number; code: string; name: string; credits: number }[]; sections: { id: number; label: string }[] } | null>(null);
  const [map, setMap] = useState<Record<number, number | "">>({});
  const [sec, setSec] = useState("");
  const [note, setNote] = useState("");
  const [partial, setPartial] = useState(false);
  const { pending, run, make, problem, setProblem, said, hush } = useAct();
  const name = (id: number) => campuses.find((c) => c.id === id)?.name ?? "";
  const order = (r: TransferRequestRow) => downloadPdf({ filename: `Transfer order ${r.order_no}`, title: "Transfer order", meta: [`Order ${r.order_no}`, `Date ${(r.decided_at ?? "").slice(0, 10).split("-").reverse().join("/")}`], school: university,
    blocks: [{ kind: "facts", items: [["Student", r.student?.full_name ?? ""], ["Admission no. (old campus)", r.student?.admission_no ?? ""], ["University register no.", r.detail?.register_no ?? "-"],
        ["Programme", r.detail?.programme ?? "-"], ["From", name(r.from_school)], ["To", name(r.to_school)], ["With effect from", (r.decided_at ?? "").slice(0, 10).split("-").reverse().join("/")]] as [string, string][] },
      { kind: "text", lines: [`The student is transferred in the same programme, with the grades and credits shown below accepted at ${name(r.to_school)}.`, r.reason ? `Reason: ${r.reason}` : ""].filter(Boolean) },
      { kind: "table", heading: "Courses accepted", headers: ["Course at the old campus", "Credits", "Grade", "Accepted as"], rows: (r.detail?.courses ?? []).map((c) => [c.from, String(c.credits), c.grade, c.to ?? "Not accepted"]) },
      { kind: "signatures", labels: ["Registrar", "Head of the campus left", "Head of the campus joined"] }] });
  const now = rows.find((r) => String(r.id) === open) ?? null, asked = now?.status === "requested";
  const show = (id: string) => {
    const r = rows.find((x) => String(x.id) === id);
    setProblem(null); setData(null); setNote(""); setPartial(false); setOpen(id);
    if (r?.status === "requested") make(async () => { const d = await transferMapping(r.student_id, r.to_school); setData(d); setSec(String(d.sections[0]?.id ?? "")); setMap(Object.fromEntries(d.rows.map((x) => [x.from_course_id, x.suggested ?? ""]))); });
  };
  const approve = (r: TransferRequestRow) => {
    const m = Object.entries(map).filter(([, v]) => v !== "").map(([k, v]) => ({ from_course_id: Number(k), to_course_id: Number(v) }));
    if (new Set(m.map((x) => x.to_course_id)).size !== m.length) { setProblem("Two courses are mapped to the same course; map each to its own."); return; }
    run(() => decideTransferRequest(r.id, true, Number(sec), m, note, partial), () => setOpen(null));
  };
  const decline = (r: TransferRequestRow) => { if (!note.trim()) { setProblem("Write a note, then press Decline."); return; } run(() => decideTransferRequest(r.id, false, null, [], note, false), () => setOpen(null)); };
  const list = [...rows].sort((a, b) => Number(b.status === "requested") - Number(a.status === "requested"));
  return (
    <>
      <Records title="Transfer requests" named rows={list} rowKey={(r) => String(r.id)} name={(r) => r.student?.full_name ?? "Student"} none="No campus has asked for a transfer" page={15} open={open} onOpen={show}
        cols={[{ head: "Student", cell: (r) => <StudentName id={r.student_id} name={r.student?.full_name ?? "Student"} />, lead: true }, { head: "From", cell: (r) => name(r.from_school), width: "19%" }, { head: "To", cell: (r) => name(r.to_school), width: "19%" }, { head: "Asked", cell: (r) => day(r.created_at), width: "12%" },
          { head: "Receiving campus", cell: (r) => (r.receiving_ok ? <State kind="ok" word="Agreed" /> : r.receiving_ok === false ? <State kind="no" word="Declined" /> : <State kind="word" word="No answer yet" />), align: "c", width: "15%" }, { head: "Status", cell: (r) => <State kind="word" word={STATUS[r.status] ?? r.status} />, width: "11%" }]} />
      <SidePanel open={!!now} onClose={() => setOpen(null)} title={now?.student?.full_name ?? "Transfer request"} foot={now && asked && data && <><Btn kind="primary" disabled={pending || !sec} onClick={() => approve(now)}>{pending ? "Saving" : "Approve and transfer"}</Btn><Btn disabled={pending} onClick={() => decline(now)}>Decline</Btn></>}>
        {now && <div className="space-y-6">
          <Facts facts={[["Admission number", now.student?.admission_no], ["From", name(now.from_school)], ["To", name(now.to_school)], ["Asked", day(now.created_at)], ["Reason", now.reason], ["Receiving campus", `${now.receiving_ok ? "Agreed" : now.receiving_ok === false ? "Declined" : "No answer yet"}${now.receiving_note ? `: ${now.receiving_note}` : ""}`],
            ["Status", STATUS[now.status] ?? now.status], ["Order", now.order_no], ["Decided", day(now.decided_at)]]} />
          {now.order_no && <Btn icon="download" disabled={pending} onClick={() => make(async () => { await order(now); })}>Transfer order</Btn>}
          {asked && !data && !problem && <p role="status">Opening the courses</p>}
          {asked && data && <>
            <section><h3 className="mb-1 text-[16px] font-semibold">Courses with a result</h3><p className="mb-3">Choose what each counts as at {name(now.to_school)}. Without an equivalent the result is not carried.</p>
              <ul className="space-y-3">{data.rows.map((x) => { const t = data.courses.find((c) => c.id === map[x.from_course_id]); return (
                <li key={x.from_course_id} className="rounded-[8px] bg-panel p-4"><b className="font-semibold">{x.code} {x.name}</b><p className="mb-2">{x.credits} credits, grade {x.grade}</p>
                  <Select aria-label={`Equivalent of ${x.code}`} value={map[x.from_course_id] ?? ""} onChange={(e) => setMap({ ...map, [x.from_course_id]: e.target.value ? Number(e.target.value) : "" })}><option value="">No equivalent</option>{data.courses.map((c) => <option key={c.id} value={c.id}>{c.code} {c.name}</option>)}</Select>
                  {t && Number(t.credits) !== Number(x.credits) && <p className="mt-2"><span className="text-down">{t.credits}</span> credits there</p>}</li>); })}</ul></section>
            <PickOne label="Section at the new campus" placeholder="Class or section" options={data.sections.map((s) => ({ value: String(s.id), label: s.label }))} value={sec} onChange={setSec} />
            <Fld label="Note" hint="Needed to decline" htmlFor="tq-n"><Input id="tq-n" value={note} onChange={(e) => setNote(e.target.value)} /></Fld>
            <Checkbox label="Approve even if some results are not carried" checked={partial} onChange={(e) => setPartial(e.target.checked)} />
          </>}
          {problem && <Note ok={false}>{problem}</Note>}
        </div>}
      </SidePanel>
      <Notice said={said} onClose={hush} />
    </>
  );
}
