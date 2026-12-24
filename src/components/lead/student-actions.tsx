"use client";
// What the office and the head do with one student's place on the rolls: provisional admission, suspension, studies over,
// withdrawing a graduation, a move to another campus, the ID card. Each opens from one button beside the student's name.
import { useEffect, useState } from "react";
import { confirmAdmission, endSuspension, markStudiesOver, returnStudent, setProvisional, suspendStudent, withdrawGraduation } from "@/app/dashboard/students/[id]/status-actions";
import { askTransfer, siblingCampuses } from "@/app/dashboard/students/[id]/photo-actions";
import { prepareIdCards, replaceIdCard } from "@/app/dashboard/students/manage/id-card-actions";
import { downloadIdCards } from "@/lib/id-card-pdf";
import { Facts, usePanelOpen } from "@/components/student/record-list";
import { Notice, day, useAct } from "@/components/student/records";
import { Btn, Fld, Input, Note, Select } from "@/ui/parts";
import { Choices, SidePanel } from "@/ui/kit";

export const STATUS_LABEL: Record<string, string> = {
  active: "Studying", suspended: "Suspended", completed_pending: "Studies over, backlogs or result pending",
  transferred: "Left (transfer)", discontinued: "Left (discontinued)", expelled: "Expelled", deceased: "Passed away", alumni: "Graduated or passed out",
};

type Props = {
  studentId: number; status: string; suspendedFrom: string | null; suspendedUntil: string | null; suspensionNote: string | null;
  higherEd: boolean; edition?: "school" | "college" | "university"; isHead: boolean; provisionalUntil: string | null; provisionalNote: string | null;
};

export function RollsButton(p: Props) {
  const [open, setOpen] = usePanelOpen<true>(null);
  const { pending, run, problem, setProblem, said, hush } = useAct();
  const [f, setF] = useState({ from: "", until: "", why: "", pUntil: "", pNote: "", over: "", mode: "undo", reason: "", order: "" });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  const [job, setJob] = useState("");
  const onRolls = ["active", "suspended", "completed_pending"].includes(p.status), here = p.status === "active" || p.status === "suspended";
  const jobs = [
    onRolls && !p.provisionalUntil && { value: "prov", label: "Mark the admission provisional" },
    here && !p.suspendedFrom && { value: "susp", label: "Suspend" },
    p.higherEd && here && { value: "over", label: "Studies over, backlogs pending" },
    p.status === "alumni" && p.isHead && { value: "grad", label: "Withdraw the graduation" },
  ].filter((x): x is { value: string; label: string } => !!x);
  const now = jobs.some((j) => j.value === job) ? job : "";
  const act = (fn: Parameters<typeof run>[0], words: string) => run(fn, () => { setJob(""); setOpen(null); }, words);
  const go = (label: string, off: boolean, fn: Parameters<typeof run>[0], words: string) => <Btn kind="primary" disabled={pending || off} onClick={() => act(fn, words)}>{pending ? "Saving" : label}</Btn>;
  return (
    <>
      <Btn onClick={() => { setProblem(null); setOpen(true); }}>On the rolls</Btn>
      <SidePanel open={!!open} onClose={() => setOpen(null)} title="On the rolls">
        <div className="space-y-6">
          <Facts facts={[["Now", STATUS_LABEL[p.status] ?? p.status], ["Suspended", p.suspendedFrom && p.suspendedUntil ? `${day(p.suspendedFrom)} to ${day(p.suspendedUntil)}` : null], ["Reason", p.suspensionNote],
            ["Provisional until", p.provisionalUntil ? day(p.provisionalUntil) : null], ["Papers pending", p.provisionalNote]]} />
          {(p.suspendedFrom || (onRolls && p.provisionalUntil) || p.status === "completed_pending") && <div className="flex flex-wrap gap-2">
            {onRolls && p.provisionalUntil && <Btn disabled={pending} onClick={() => act(() => confirmAdmission(p.studentId), "Admission confirmed.")}>Papers received, confirm</Btn>}
            {p.suspendedFrom && <Btn disabled={pending} onClick={() => act(() => endSuspension(p.studentId, ""), "Suspension ended.")}>End the suspension now</Btn>}
            {p.status === "completed_pending" && <Btn disabled={pending} onClick={() => act(() => returnStudent(p.studentId, "Back to studying"), "Back on the rolls as studying.")}>Back to studying</Btn>}
          </div>}
          {jobs.length > 0 && <Choices label="Change the status" options={jobs} value={now} onChange={(v) => { setProblem(null); setJob(v[0]); }} />}
          {now === "prov" && <div className="space-y-4">
            <Fld label="Provisional until" htmlFor="sr-pu"><Input required type="date" id="sr-pu" value={f.pUntil} onChange={set("pUntil")} /></Fld>
            <Fld label="Papers pending" htmlFor="sr-pn"><Input required id="sr-pn" maxLength={200} placeholder="Class 12 marksheet, migration certificate" value={f.pNote} onChange={set("pNote")} /></Fld>
            {go("Mark provisional", !f.pUntil || !f.pNote.trim(), () => setProvisional(p.studentId, f.pUntil, f.pNote), "Marked provisional.")}
          </div>}
          {now === "susp" && <div className="space-y-4">
            <div className="grid grid-cols-2 gap-4"><Fld label="First day" htmlFor="sr-f"><Input required type="date" id="sr-f" value={f.from} onChange={set("from")} /></Fld><Fld label="Last day" htmlFor="sr-u"><Input required type="date" id="sr-u" value={f.until} onChange={set("until")} /></Fld></div>
            <Fld label="Reason or order no" htmlFor="sr-w"><Input required id="sr-w" maxLength={200} value={f.why} onChange={set("why")} /></Fld>
            {go("Suspend", !f.from || !f.until || !f.why.trim(), () => suspendStudent(p.studentId, f.from, f.until, f.why), "Suspension saved.")}
          </div>}
          {now === "over" && <div className="space-y-4">
            <Fld label="Note" htmlFor="sr-o"><Input id="sr-o" maxLength={300} value={f.over} onChange={set("over")} /></Fld>
            {go("Mark studies over", false, () => markStudiesOver(p.studentId, f.over), "Marked: studies over, backlogs pending.")}
          </div>}
          {now === "grad" && <div className="space-y-4">
            <Fld label="How" htmlFor="sr-m"><Select id="sr-m" value={f.mode} onChange={(e) => setF({ ...f, mode: e.target.value })}><option value="undo">Undo (a mistake, within 30 days)</option><option value="revoke">Revoke the degree (by order)</option></Select></Fld>
            <Fld label="Reason" htmlFor="sr-r"><Input required id="sr-r" maxLength={300} value={f.reason} onChange={set("reason")} /></Fld>
            <Fld label="Order no" htmlFor="sr-n"><Input required={f.mode === "revoke"} id="sr-n" maxLength={80} value={f.order} onChange={set("order")} /></Fld>
            {go("Withdraw the graduation", !f.reason.trim() || (f.mode === "revoke" && !f.order.trim()), () => withdrawGraduation(p.studentId, f.mode as "undo" | "revoke", f.reason, f.order), "Graduation withdrawn.")}
          </div>}
          {!onRolls && p.status !== "alumni" && <p>To bring the student back, open Student records, show those who left, and choose Bring back.</p>}
          {problem && <Note ok={false}>{problem}</Note>}
        </div>
      </SidePanel>
      <Notice said={said} onClose={hush} />
    </>
  );
}

// At a campus of a university: ask central administration to move this student to another campus.
export function TransferButton({ studentId }: { studentId: number }) {
  const [campuses, setCampuses] = useState<{ id: number; name: string }[]>([]);
  const [open, setOpen] = usePanelOpen<true>(null);
  const [to, setTo] = useState(0);
  const [reason, setReason] = useState("");
  const { pending, run, problem, said, hush } = useAct();
  useEffect(() => { void siblingCampuses().then((c) => { setCampuses(c); setTo(c[0]?.id ?? 0); }); }, []);
  if (!campuses.length) return null;
  return (
    <>
      <Btn onClick={() => setOpen(true)}>Move to another campus</Btn>
      <SidePanel open={!!open} onClose={() => setOpen(null)} title="Move to another campus" foot={<Btn kind="primary" disabled={pending || !to} onClick={() => run(() => askTransfer(studentId, to, reason), () => setOpen(null))}>{pending ? "Sending" : "Ask for the transfer"}</Btn>}>
        <div className="space-y-5">
          <Fld label="Campus" htmlFor="st-c"><Select required id="st-c" value={to} onChange={(e) => setTo(Number(e.target.value))}>{campuses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Fld>
          <Fld label="Reason" htmlFor="st-r"><Input id="st-r" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} /></Fld>
          {problem && <Note ok={false}>{problem}</Note>}
        </div>
      </SidePanel>
      <Notice said={said} onClose={hush} />
    </>
  );
}

// Printing again gives the same card; a lost or damaged one is replaced, and its QR code no longer checks as valid.
export function IdCardButton({ studentId, name, hasCard }: { studentId: number; name: string; hasCard: boolean }) {
  const [open, setOpen] = usePanelOpen<true>(null);
  const [why, setWhy] = useState("");
  const { pending, make, problem, said, setSaid, hush } = useAct();
  const print = (fn: () => ReturnType<typeof prepareIdCards>, words: string) => make(async () => {
    const r = await fn();
    if (!r.ok) return r.error;
    await downloadIdCards(r.sheet, `ID card ${name} ${r.sheet.yearName}`);
    setSaid({ ok: true, text: words }); setWhy(""); setOpen(null);
  });
  return (
    <>
      <Btn onClick={() => setOpen(true)}>ID card</Btn>
      <SidePanel open={!!open} onClose={() => setOpen(null)} title="ID card">
        <div className="space-y-8">
          <div className="space-y-3"><p>{hasCard ? "This year's card is printed. Printing again gives the same card." : "No card printed for this year yet."}</p>
            <Btn kind="primary" icon="print" disabled={pending} onClick={() => print(() => prepareIdCards({ studentId }), "Card ready.")}>{pending ? "Making the card" : "Print the card"}</Btn></div>
          {hasCard && <div className="space-y-3">
            <h3 className="ct-h2">Lost or damaged</h3>
            <Fld label="Why is it replaced" htmlFor="id-w"><Input required id="id-w" value={why} onChange={(e) => setWhy(e.target.value)} /></Fld>
            <Btn disabled={pending || !why.trim()} onClick={() => print(() => replaceIdCard(studentId, why), "New card ready. The old card's QR code no longer checks as valid.")}>Make a new card</Btn>
          </div>}
          {problem && <Note ok={false}>{problem}</Note>}
        </div>
      </SidePanel>
      <Notice said={said} onClose={hush} />
    </>
  );
}
