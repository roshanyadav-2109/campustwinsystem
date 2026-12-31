"use client";
// Leave for a student and for a parent. Colleges and universities: students apply themselves, with a kind and a proof. Schools:
// the parent applies; a student there only gives reasons for days marked absent. The form is on the page, a block of its own width,
// beside the attendance the leave touches; every request is in the table under them.
import { useState } from "react";
import { Face, AreaTrend, Card } from "@/ui/parts";
import { PageHeader } from "@/components/ui/page-header";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { Choices, ConfirmDialog, FactsTable, FileName, Icon, SidePanel, StateButton } from "@/ui/kit";
import { useI18n } from "@/i18n/provider";
import { intlTag } from "@/i18n";
import { useChosenChild } from "@/lib/chosen-child";
import type { AbsenceNotice } from "@/lib/data/absence";
import { applyLeave, applyStudentLeave, explainAbsences, leaveProofLink, signLeaveProof } from "@/app/dashboard/leave/actions";
import { FilePick } from "./file-pick";
import { FigBlock, FigBlocks } from "@/ui/fig-blocks";
import { day, Notice, Records, State, useAct, type StateKind } from "./records";

export type LeaveRow = { id: number; student: string; photo?: string | null; gender?: string | null; from: string; to: string; reason: string; status: string; kind: string; proof: string | null; note: string | null };
type Kind = "leave" | "medical" | "on_duty";
type Child = { id: number; full_name: string };
const KINDS: { value: Kind; label: string }[] = [{ value: "leave", label: "Leave" }, { value: "medical", label: "Medical leave" }, { value: "on_duty", label: "Event or sports" }];
const kindWord = (k: string) => KINDS.find((x) => x.value === k)?.label ?? "Leave";
/** One student's attendance so far: the same figures as their Overview. */
export type LeaveAttendance = { pct: number | null; present: number; total: number; minimum: number; weeks: { start: string; ok: number; n: number; pct: number }[] };
const SIGN: Record<string, [StateKind, string]> = { pending: ["word", "Waiting for approval"], approved: ["ok", "Approved"], rejected: ["no", "Declined"], cancelled: ["word", "Cancelled"] };

export function StudentLeave({ title, higherEd, guardian, students, leaves, notices, today, attendance }: {
  title: string; higherEd: boolean; guardian: boolean;
  /** Who leave can be asked for here: none for a school student. */
  students: Child[]; leaves: LeaveRow[]; notices: AbsenceNotice[]; today: string; attendance: Record<number, LeaveAttendance | null>;
}) {
  const { t, locale } = useI18n();
  const d = (iso: string) => day(iso, intlTag[locale]);
  const canApply = students.length > 0;
  const seesLeave = guardian || higherEd;
  const [open, setOpen] = useState<string | null>(null);
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [leaving, setLeaving] = useState<{ to: string | null } | null>(null);
  const act = useAct();

  // the form
  const chosen = useChosenChild();
  const [picked, setPicked] = useState<number | null>(null);
  const studentId = picked ?? students.find((c) => c.id === chosen)?.id ?? students[0]?.id ?? 0;
  const blank = { kind: "leave" as Kind, from: today, to: today, reason: "", file: null as File | null };
  const [f, setF] = useState(blank);
  const [asking, setAsking] = useState(false);
  const [why, setWhy] = useState("");
  const proof = higherEd && f.kind !== "leave";
  const backwards = !!f.from && !!f.to && f.to < f.from;
  const ready = !!f.from && !!f.to && !backwards && !!f.reason.trim() && (!proof || !!f.file);
  const typed = (open === "reasons" || !!open?.startsWith("n")) && !!why.trim();

  const go = (to: string | null) => { act.setProblem(null); setWhy(""); setOpen(to); };
  const show = (to: string | null) => { if (act.pending || to === open) return; if (typed) setLeaving({ to }); else go(to); };
  const send = () => act.run(async () => {
    if (!higherEd) return applyLeave({ studentId, fromDate: f.from, toDate: f.to, reason: f.reason });
    let key: string | null = null;
    if (proof && f.file) {
      const s = await signLeaveProof(studentId, f.file.type, f.file.size);
      if (!s.ok) return s;
      const put = await fetch(s.uploadUrl, { method: "PUT", body: f.file, headers: { "Content-Type": f.file.type } });
      if (!put.ok) return { ok: false, error: "The upload failed. Try again." };
      key = s.key;
    }
    return applyStudentLeave({ studentId, fromDate: f.from, toDate: f.to, reason: f.reason, kind: f.kind, fileKey: key });
  }, () => setF(blank), "Leave request sent. You will be told the decision.");
  const explain = (ids: number[]) => act.run(() => explainAbsences(ids, why), () => { setTicked(new Set()); go(null); }, ids.length === 1 ? "Reason sent" : `Reason sent for ${ids.length} days`);

  const many = new Set([...leaves.map((l) => l.student), ...notices.map((n) => n.studentName)]).size > 1;
  const leave = open?.startsWith("l") ? leaves.find((l) => `l${l.id}` === open) : undefined;
  const notice = open?.startsWith("n") ? notices.find((n) => `n${n.id}` === open) : undefined;
  const status = (s: string, full?: boolean) => { const [kind, word] = SIGN[s] ?? ["word", s]; return <State kind={kind} word={locale === "en" ? word : t(`leave.${s}`)} full={full} />; };
  const reasonState = (n: AbsenceNotice, full?: boolean) => n.status === "pending" ? <State kind="act" word={t("leave.awaitingReason")} /> : <State kind="ok" word={t("leave.explained")} full={full} />;
  const reasonField = <Field label={t("leave.absenceReason")} htmlFor="absence-why"><Textarea id="absence-why" required rows={3} value={why} onChange={(e) => setWhy(e.target.value)} /></Field>;
  const reasonButton = (ids: number[]) => <StateButton state={act.pending ? "working" : act.problem ? "failed" : "ready"} ready="Send" working="Sending" done="Sent" disabled={!why || !ids.length} onClick={() => explain(ids)} />;
  const problem = act.problem && <p role="alert" className="kc-warn mt-5"><Icon name="warning-circle" size={18} />{act.problem}</p>;

  const panel = leave ? {
    title: higherEd ? kindWord(leave.kind) : "Leave",
    body: <FactsTable facts={[["Status", status(leave.status, true)], [t("common.student"), many && leave.student], [t("leave.from"), d(leave.from)], [t("leave.to"), d(leave.to)], [t("leave.reason"), leave.reason],
      ["Proof", leave.proof && <Proof id={leave.id} type={leave.proof} />], [leave.status === "rejected" ? "Why declined" : "Why cancelled", (leave.status === "rejected" || leave.status === "cancelled") && leave.note]]} />,
  } : notice ? {
    title: "Absent",
    body: <><FactsTable facts={[["Date", d(notice.on_date)], [t("common.student"), many && notice.studentName], ["Status", reasonState(notice, true)], [t("leave.reason"), notice.reason]]} />
      {notice.status === "pending" && <div className="mt-6">{reasonField}{problem}</div>}</>,
    foot: notice.status === "pending" ? reasonButton([notice.id]) : undefined,
  } : open === "reasons" ? {
    title: ticked.size === 1 ? "Reason for 1 day" : `Reason for ${ticked.size} days`,
    body: <><FactsTable facts={notices.filter((n) => ticked.has(`n${n.id}`)).map((n) => [d(n.on_date), many ? n.studentName : "Absent"])} /><div className="mt-6">{reasonField}{problem}</div></>,
    foot: reasonButton([...ticked].map((k) => Number(k.slice(1)))),
  } : null;

  const child = students.find((c) => c.id === studentId);
  const a = attendance[studentId];
  const whole = a?.pct == null ? 0 : Math.round(a.pct), low = a?.pct != null && a.pct < a.minimum;
  const unit = higherEd ? "classes" : "days";
  const trend = !!a && a.weeks.length > 1;

  return (
    <div>
      <PageHeader title={title} />
      {canApply && (
        <div className="@container mb-9"><div className={`grid gap-4 @[780px]:grid-cols-[minmax(0,540px)_minmax(0,1fr)] ${trend ? "" : "items-start"}`}>
          <Card title="Apply for leave">
            <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); if (ready && !act.pending) setAsking(true); }}>
              {students.length > 1 && (
                <Field label={t("common.student")} htmlFor="leave-who">
                  <Select id="leave-who" required value={studentId} onChange={(e) => setPicked(Number(e.target.value))}>{students.map((c) => <option key={c.id} value={c.id}>{c.full_name}</option>)}</Select>
                </Field>
              )}
              {higherEd && <Choices label="Kind of leave" options={KINDS} value={f.kind} onChange={([v]) => setF({ ...f, kind: v as Kind, file: null })} />}
              <div className="grid grid-cols-2 gap-3">
                <Field label={t("leave.from")} htmlFor="leave-from"><Input id="leave-from" required type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value, to: f.to && f.to < e.target.value ? e.target.value : f.to })} /></Field>
                <Field label={t("leave.to")} htmlFor="leave-to"><Input id="leave-to" required type="date" min={f.from || undefined} value={f.to} aria-invalid={backwards || undefined} aria-describedby={backwards ? "leave-dates" : undefined} onChange={(e) => setF({ ...f, to: e.target.value })} /></Field>
                {backwards && <p id="leave-dates" role="alert" className="kc-warn col-span-2"><Icon name="warning-circle" size={18} />The last day is before the first day. Change one of them.</p>}
              </div>
              <Field label={f.kind === "on_duty" ? "The event and your part in it" : t("leave.reason")} htmlFor="leave-why"><Textarea id="leave-why" required rows={2} value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} /></Field>
              {proof && (
                <Field label={f.kind === "medical" ? "Medical certificate" : "Certificate or letter from the event"} hint="PDF, JPG or PNG, up to 10 MB">
                  <FilePick label={f.kind === "medical" ? "Medical certificate" : "Certificate or letter from the event"} required file={f.file} accept="application/pdf,image/jpeg,image/png" onPick={(file) => setF({ ...f, file })} disabled={act.pending} />
                </Field>
              )}
              {!panel && problem}
              <StateButton type="submit" state={!panel && act.pending ? "working" : !panel && act.problem ? "failed" : "ready"} ready="Send request" working="Sending" done="Sent" disabled={!ready} />
            </form>
          </Card>
          {a?.pct != null && (
            <Card title={students.length > 1 && child ? `Attendance of ${child.full_name}` : "Attendance"}>
              <FigBlocks><FigBlock label={higherEd ? "Attendance, this semester" : "Attendance, this year"} value={`${low && whole >= a.minimum ? a.pct.toFixed(1) : whole}%`} bad={low}><small>{a.present}/{a.total} {unit}</small></FigBlock></FigBlocks>
              {trend && (
                <div>
                  <AreaTrend limit={a.minimum} label="Attendance by week" height={higherEd ? 226 : 170} min={Math.min(a.minimum, ...a.weeks.map((w) => w.pct)) > 50 ? 50 : 0} max={100} format={(n) => `${Math.round(n)}%`}
                    points={a.weeks.map((w) => ({ label: d(w.start).split(" ").slice(1).join(" "), value: w.pct, tip: `${w.ok}/${w.n} ${unit}, ${w.pct}%` }))} />
                </div>
              )}
            </Card>
          )}
        </div></div>
      )}
      {seesLeave && (
        <Records title="Leave requests" named={canApply} rows={leaves} rowKey={(l) => `l${l.id}`} name={(l) => `${kindWord(l.kind)}, ${d(l.from)}`} none="No leave requests yet" open={open} onOpen={show}
          phone={(l) => ({ title: many ? l.student : l.reason, pic: many && <Face name={l.student} photo={l.photo} gender={l.gender} size={40} />, line: many ? l.reason : null, act: "View",
            chips: [{ text: l.to !== l.from ? `${d(l.from)} to ${d(l.to)}` : d(l.from) }, higherEd && { text: kindWord(l.kind) }, { text: locale === "en" ? SIGN[l.status]?.[1] ?? l.status : t(`leave.${l.status}`), tone: l.status === "approved" ? "good" : l.status === "rejected" ? "bad" : undefined }] })}
          cols={[
            { head: t("leave.from"), cell: (l) => <span className="whitespace-nowrap">{d(l.from)}</span>, lead: true, width: "15%" },
            { head: t("leave.to"), cell: (l) => <span className="whitespace-nowrap">{d(l.to)}</span>, width: "15%" },
            ...(many ? [{ head: t("common.student"), cell: (l: LeaveRow) => <span className="flex items-center gap-3"><Face name={l.student} photo={l.photo} gender={l.gender} size={28} />{l.student}</span>, width: "18%" }] : []),
            ...(higherEd ? [{ head: "Kind", cell: (l: LeaveRow) => kindWord(l.kind), width: "17%" }] : []),
            { head: t("leave.reason"), cell: (l) => <span className="line-clamp-2">{l.reason}</span> },
            { head: t("leave.status"), cell: (l) => status(l.status), align: "c", width: "18%" },
          ]} />
      )}
      {(notices.length > 0 || !seesLeave) && (
        <Records title="Days marked absent" named={seesLeave} rows={notices} rowKey={(n) => `n${n.id}`} name={(n) => `${n.studentName}, ${d(n.on_date)}`} none="No days marked absent" open={open} onOpen={show}
          phone={(n) => ({ title: many ? n.studentName : d(n.on_date), pic: many && <Face name={n.studentName} photo={n.photo} gender={n.gender} size={40} />, line: n.reason, act: n.status === "pending" ? "Give reason" : "View",
            chips: [many && { text: d(n.on_date) }, n.status === "pending" ? { text: t("leave.awaitingReason"), tone: "bad" } : { text: t("leave.explained"), tone: "good" }] })}
          tick={{ can: (n) => n.status === "pending", on: ticked, set: setTicked }}
          bar={ticked.size > 0 && (
            <div className="ct-filterbar"><Button size="sm" variant="subtle" onClick={() => show("reasons")}>{t("leave.applyToSelected", { n: ticked.size })}</Button><button type="button" className="kc-clear" onClick={() => setTicked(new Set())}>Clear</button></div>
          )}
          cols={[
            { head: "Date", cell: (n) => <span className="whitespace-nowrap">{d(n.on_date)}</span>, lead: true, width: "18%" },
            ...(many ? [{ head: t("common.student"), cell: (n: AbsenceNotice) => <span className="flex items-center gap-3"><Face name={n.studentName} photo={n.photo} gender={n.gender} size={28} />{n.studentName}</span>, width: "20%" }] : []),
            { head: t("leave.reason"), cell: (n) => <span className="line-clamp-2">{n.reason}</span> },
            { head: t("leave.status"), cell: (n) => reasonState(n), align: "c", width: "20%" },
          ]} />
      )}
      <SidePanel open={!!panel} title={panel?.title ?? ""} onClose={() => show(null)} foot={panel?.foot}>{panel?.body}</SidePanel>
      <ConfirmDialog open={asking} title="Send this leave request?" confirm="Send" keep="Go back" onClose={() => setAsking(false)} onConfirm={() => { setAsking(false); send(); }}>
        <p>{higherEd ? `${kindWord(f.kind)}, ` : ""}{f.from === f.to ? d(f.from) : `${d(f.from)} to ${d(f.to)}`}</p>
      </ConfirmDialog>
      <ConfirmDialog open={!!leaving} title="Leave without sending?" confirm="Leave" keep="Go back" onClose={() => setLeaving(null)} onConfirm={() => { const to = leaving?.to ?? null; setLeaving(null); go(to); }}>
        <p>This has not been sent.</p>
      </ConfirmDialog>
      <Notice said={act.said} onClose={act.hush} />
    </div>
  );
}

// The proof opens in a new tab through a link that lasts a few minutes.
function Proof({ id, type }: { id: number; type: string }) {
  const [err, setErr] = useState<string | null>(null);
  return (
    <>
      <button type="button" className="max-w-full underline underline-offset-[3px]" onClick={() => {
        const w = window.open("about:blank", "_blank");
        void leaveProofLink(id).then((r) => { if (r.ok && w) { w.opener = null; w.location.href = r.url; } else { w?.close(); setErr(r.ok ? "Allow pop-ups to open it." : r.error); } });
      }}><FileName name={`proof.${type}`} label="Open proof" /></button>
      {err && <p role="alert" className="kc-warn mt-2"><Icon name="warning-circle" size={18} />{err}</p>}
    </>
  );
}
