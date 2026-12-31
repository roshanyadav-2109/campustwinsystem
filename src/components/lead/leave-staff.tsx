"use client";
// Student leave for those who decide it: three figures, the requests (waiting first), then the absences and their reasons.
import { approveLeaves, decideLeave, leaveProofLink } from "@/app/dashboard/leave/actions";
import { Decisions, type Request } from "@/components/lead/decisions";
import { Records, State, day, openLink, useAct, type Col } from "@/components/student/records";
import { Face, Btn, Note, PageHead } from "@/ui/parts";
import { Insight, InsightRow } from "@/ui/kit";
import type { AbsenceNotice } from "@/lib/data/absence";

export type LeaveRow = { id: number; student: string; photo?: string | null; gender?: string | null; from: string; to: string; reason: string; status: string; kind: string; proof: boolean; note: string | null };
type Row = Request & LeaveRow & { dates: string; type: string };
const WORD: Record<string, string> = { pending: "Waiting", approved: "Approved", rejected: "Declined", cancelled: "Cancelled" };
const KIND: Record<string, string> = { medical: "Medical", on_duty: "Event or sports", leave: "Leave" };
const state = (s: string, full?: boolean) => <State full={full} kind={s === "approved" ? "ok" : s === "rejected" ? "no" : s === "pending" ? "act" : "word"} word={WORD[s] ?? s} />;

function Proof({ id }: { id: number }) {
  const { pending, make, problem } = useAct();
  return <div className="space-y-2"><Btn size={28} icon="paperclip" disabled={pending} onClick={() => make(() => openLink(() => leaveProofLink(id)))}>Open the proof</Btn>{problem && <Note ok={false}>{problem}</Note>}</div>;
}

export function StaffLeave({ title, leaves, notices, today, higherEd }: { title: string; leaves: LeaveRow[]; notices: AbsenceNotice[]; today: string; higherEd: boolean }) {
  const rows: Row[] = leaves.map((l): Row => {
    const dates = l.to !== l.from ? `${day(l.from)} to ${day(l.to)}` : day(l.from), type = KIND[l.kind] ?? "Leave";
    return { ...l, name: l.student, waiting: l.status === "pending", dates, type,
      facts: [["Status", state(l.status, true)], ["Kind", type], ["Dates", dates], ["Reason", l.reason], [l.status === "rejected" ? "Why declined" : "Note", l.note]] };
  }).sort((a, b) => Number(b.waiting) - Number(a.waiting));
  const waiting = rows.filter((r) => r.waiting).length;
  const away = rows.filter((r) => r.status === "approved" && r.from <= today && r.to >= today).length;
  const silent = notices.filter((n) => n.status === "pending").length;
  const cols: Col<Row>[] = [
    { head: "Student", lead: true, width: "24%", cell: (r) => <span className="flex items-center gap-3"><Face name={r.student} photo={r.photo} gender={r.gender} size={28} />{r.student}</span> },
    ...(higherEd ? [{ head: "Kind", width: "14%", cell: (r: Row) => r.type }] : []),
    { head: "Dates", width: "24%", cell: (r) => r.dates },
    { head: "Reason", cell: (r) => <span className="line-clamp-1">{r.reason}</span> },
    { head: "Status", width: "130px", cell: (r) => state(r.status) },
  ];
  return (
    <>
      <PageHead title={title} />
      <InsightRow>
        <Insight title="Waiting for you" figure={waiting} bad={waiting > 0} />
        <Insight title="On leave today" figure={away} />
        <Insight title="Absent without a reason yet" figure={silent} bad={silent > 0} />
      </InsightRow>
      <Decisions<Row> title="Leave requests" rows={rows} cols={cols} none="No leave requests yet." noteMax={300} noteLabel="Why it is declined (the family sees this)"
        filters={[
          { key: "status", label: "Show", all: "All", start: waiting ? "pending" : "", options: Object.entries(WORD).map(([value, label]) => ({ value, label })), test: (r, v) => r.status === v },
          ...(higherEd ? [{ key: "kind", label: "Kind", all: "All", options: Object.entries(KIND).map(([value, label]) => ({ value, label })), test: (r: Row, v: string) => r.kind === v }] : []),
        ]}
        phone={(r) => ({ title: r.student, pic: <Face name={r.student} photo={r.photo} gender={r.gender} size={40} />, line: r.reason, act: r.waiting ? "Decide" : "View",
          chips: [{ text: r.dates }, higherEd && { text: r.type }, !r.waiting && { text: WORD[r.status] ?? r.status, tone: r.status === "approved" ? "good" : r.status === "rejected" ? "bad" : undefined }] })}
        yes={{ word: "Approve", done: "Approved" }} no={{ word: "Decline", done: "Declined", needsNote: true }}
        decide={(r, ok, note) => decideLeave(r.id, ok ? "approved" : "rejected", ok ? undefined : note)} many={approveLeaves}
        extra={(r) => r.proof && <Proof id={r.id} />} />
      <Records<AbsenceNotice> title="Absences" named rows={notices} rowKey={(n) => String(n.id)} name={(n) => n.studentName} none="No absences this year."
        phone={(n) => ({ title: n.studentName, pic: <Face name={n.studentName} photo={n.photo} gender={n.gender} size={40} />, line: n.status === "pending" ? null : n.reason, chips: [{ text: day(n.on_date) }, n.status === "pending" && { text: "No reason yet", tone: "bad" }] })} page={12}
        filters={[{ key: "why", label: "Show", all: "All", options: [{ value: "pending", label: "Waiting for a reason" }, { value: "explained", label: "With a reason" }], test: (n, v) => (n.status === "pending") === (v === "pending") }]}
        cols={[{ head: "Student", lead: true, width: "24%", cell: (n) => <span className="flex items-center gap-3"><Face name={n.studentName} photo={n.photo} gender={n.gender} size={28} />{n.studentName}</span> }, { head: "Absent on", width: "24%", cell: (n) => day(n.on_date) }, { head: "Reason", cell: (n) => (n.status === "pending" ? "Waiting for the family" : n.reason ?? "") }]} />
    </>
  );
}
