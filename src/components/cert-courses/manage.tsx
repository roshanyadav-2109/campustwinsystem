"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { downloadPdf } from "@/lib/pdf";
import { addStudent, decide, deleteCourse, deleteSession, finishCourse, findStudents, markAttendance, revokeCertificate, saveMarks, saveSession, setStatus, withdraw, certificateData } from "@/app/dashboard/certification-courses/actions";
import { CourseForm } from "./course-form";
import { certPdf } from "./cert-pdf";
import { istToday } from "@/components/graduation/bits";
import { Msg, useRun } from "./shared";
import { MODE, dmy, hrs, type CcDetail, type CcHome } from "./types";
import { AskButton } from "@/components/student/ask-button";

type Tab = "students" | "sessions" | "result" | "settings";
const TH = "py-1 pr-3 text-left font-medium";
const TD = "py-1.5 pr-3 align-top";
const STATUS: Record<string, string> = { applied: "To decide", waitlist: "Waiting list", enrolled: "In", rejected: "Not accepted" };

export function ManageCourse({ d, opts, verifyBase }: { d: CcDetail; opts: CcHome["create"]; verifyBase: string }) {
  const router = useRouter();
  const c = d.course;
  const [tab, setTab] = useState<Tab>("students");
  const { pending, msg, run, setMsg } = useRun();
  const TABS: [Tab, string][] = [["students", `Students (${d.rows.filter((r) => r.status !== "rejected").length})`], ["sessions", "Sessions and attendance"], ["result", "Marks and result"], ["settings", "Course settings"]];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-ink-700">
        <span>{[c.department, hrs(c.hours), MODE[c.mode], c.starts_on ? `${dmy(c.starts_on)}${c.ends_on ? ` to ${dmy(c.ends_on)}` : ""}` : null, c.coordinator ? `Coordinator ${c.coordinator}` : null].filter(Boolean).join(", ")}</span>
        <span className="font-medium text-ink-900">{c.status === "open" ? "Open for applications" : c.status === "closed" ? "Closed" : "Draft, students cannot see it yet"}</span>
        {d.manage && (
          <span className="flex items-center gap-2">
            {c.status !== "open" && <Button size="sm" variant="subtle" disabled={pending} onClick={() => run(() => setStatus(c.id, "open"))}>Open it</Button>}
            {c.status === "open" && <Button size="sm" variant="subtle" disabled={pending} onClick={() => run(() => setStatus(c.id, "closed"))}>Close it</Button>}
          </span>
        )}
      </div>
      <Msg msg={msg} />
      <div role="tablist" className="flex flex-wrap gap-1 border-b border-hair">
        {TABS.map(([k, l]) => (
          <button key={k} role="tab" type="button" aria-selected={tab === k} onClick={() => { setTab(k); setMsg(null); }}
            className={`-mb-px border-b-2 px-3 py-1.5 text-[13px] font-medium ${tab === k ? "border-ink-900 text-ink-900" : "border-transparent text-ink-500 hover:text-ink-900"}`}>{l}</button>
        ))}
      </div>

      {tab === "students" && <Students d={d} pending={pending} run={run} />}
      {tab === "sessions" && <Sessions d={d} pending={pending} run={run} />}
      {tab === "result" && <Result d={d} pending={pending} run={run} verifyBase={verifyBase} />}
      {tab === "settings" && (
        <Card>
          <CardBody className="space-y-4">
            {d.manage && opts ? <CourseForm course={c} opts={opts} /> : <p className="text-[13.5px] text-ink-500">You can read this course but not change it.</p>}
            {d.manage && (
              <div className="border-t border-hair pt-3">
                <AskButton size={28} kind="danger" icon="trash" label="Remove the course" ask="Remove this course?" confirm="Remove" disabled={pending} act={() => deleteCourse(c.id)} after={() => router.push("/dashboard/certification-courses")}>Only a course with no students can be removed.</AskButton>
              </div>
            )}
          </CardBody>
        </Card>
      )}
    </div>
  );
}

type P = { d: CcDetail; pending: boolean; run: ReturnType<typeof useRun>["run"] };

function Students({ d, pending, run }: P) {
  const [reason, setReason] = useState<Record<number, string>>({});
  const [q, setQ] = useState("");
  const [found, setFound] = useState<{ id: number; name: string; admission_no: string }[]>([]);
  const c = d.course;
  const rows = d.rows;
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader title="Applications and class list" />
        {rows.length === 0 ? <CardBody><p className="text-[13.5px] text-ink-500">Nobody has applied yet.</p></CardBody> : (
          <CardBody className="overflow-x-auto text-[13px]">
            <table className="w-full min-w-[34rem]"><thead className="text-ink-500"><tr><th className={TH}>Student</th><th className={TH}>Status</th><th className={TH}>Applied</th><th /></tr></thead>
              <tbody>{rows.map((r) => (
                <tr key={r.id} className="border-t border-hair">
                  <td className={TD}>{r.name} <span className="text-ink-500">{r.admission_no}</span></td>
                  <td className={TD}>{STATUS[r.status] ?? r.status}{r.status === "rejected" && r.note ? `: ${r.note}` : ""}</td>
                  <td className={TD}>{dmy(r.applied_at)}</td>
                  <td className={`${TD} text-right`}>
                    {d.manage && r.status === "applied" && (
                      <span className="inline-flex flex-wrap items-center justify-end gap-1.5">
                        <Button size="sm" disabled={pending} onClick={() => run(() => decide(r.id, true, ""))}>Accept</Button>
                        <input aria-label={`Reason to refuse ${r.name}`} placeholder="Reason, to refuse" className="h-7 w-36 rounded-[6px] border border-[#d6d9d8] px-2 text-[13px]" value={reason[r.id] ?? ""} onChange={(e) => setReason({ ...reason, [r.id]: e.target.value })} />
                        <Button size="sm" variant="subtle" disabled={pending || (reason[r.id] ?? "").trim().length < 3} onClick={() => run(() => decide(r.id, false, reason[r.id] ?? ""))}>Refuse</Button>
                      </span>
                    )}
                    {d.manage && (r.status === "enrolled" || r.status === "waitlist") && r.result == null && <Button size="sm" variant="ghost" disabled={pending} onClick={() => run(() => withdraw(r.id))}>Take off</Button>}
                  </td>
                </tr>))}</tbody></table>
          </CardBody>
        )}
      </Card>
      {d.manage && (
        <Card>
          <CardHeader title="Add a student" />
          <CardBody className="space-y-2">
            <form className="flex flex-wrap items-end gap-2" onSubmit={async (e) => { e.preventDefault(); setFound(await findStudents(c.id, q)); }}>
              <Field label="Name or admission number" htmlFor="cc-find"><Input id="cc-find" value={q} onChange={(e) => setQ(e.target.value)} /></Field>
              <Button size="sm" variant="subtle" type="submit" disabled={q.trim().length < 2}>Search</Button>
            </form>
            {found.length > 0 && (
              <ul className="divide-y divide-hair text-[13px]">
                {found.map((s) => (
                  <li key={s.id} className="flex items-center justify-between gap-3 py-1.5">
                    <span>{s.name} <span className="text-ink-500">{s.admission_no}</span></span>
                    <Button size="sm" disabled={pending} onClick={() => run(() => addStudent(c.id, s.id), (r) => { if (r.ok) setFound(found.filter((x) => x.id !== s.id)); })}>Add</Button>
                  </li>
                ))}
              </ul>
            )}
          </CardBody>
        </Card>
      )}
    </div>
  );
}

function Sessions({ d, pending, run }: P) {
  const c = d.course;
  const today = istToday();
  const [on, setOn] = useState(today);
  const [topic, setTopic] = useState("");
  const [hours, setHours] = useState("");
  const [open, setOpen] = useState<number | null>(null);
  const [ticks, setTicks] = useState<Record<number, boolean>>({});
  const roll = d.rows.filter((r) => r.status === "enrolled");
  const start = (sid: number) => {
    setOpen(sid);
    const t: Record<number, boolean> = {};
    for (const r of roll) t[r.student_id] = r.ticks[String(sid)] ?? false;
    setTicks(t);
  };
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader title="Sessions" />
        <CardBody className="space-y-3 text-[13px]">
          {d.sessions.length === 0 && <p className="text-ink-500">No session yet.</p>}
          {d.sessions.map((s) => (
            <div key={s.id} className="border-t border-hair pt-2 first:border-0 first:pt-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>{dmy(s.on_date)}{s.topic ? `, ${s.topic}` : ""}{s.hours ? `, ${hrs(s.hours)}` : ""} <span className="text-ink-500">{s.taken ? `${s.present} present` : "attendance not marked"}</span></span>
                {d.manage && (
                  <span className="flex items-center gap-1.5">
                    <Button size="sm" variant="subtle" disabled={pending || roll.length === 0 || s.on_date > today} onClick={() => (open === s.id ? setOpen(null) : start(s.id))}>{open === s.id ? "Close" : "Mark attendance"}</Button>
                    <AskButton size={28} kind="danger" icon="trash" label="Remove" name={`Remove the session of ${dmy(s.on_date)}`} ask={`Remove the session of ${dmy(s.on_date)}?`} disabled={pending} act={() => deleteSession(s.id)}>{s.taken ? "Attendance is marked for it." : undefined}</AskButton>
                  </span>
                )}
              </div>
              {open === s.id && (
                <div className="mt-2 space-y-2 rounded-md border border-hair p-3">
                  <div className="flex flex-wrap gap-x-5 gap-y-1">
                    {roll.map((r) => <label key={r.student_id} className="flex items-center gap-1.5"><input type="checkbox" checked={!!ticks[r.student_id]} onChange={() => setTicks({ ...ticks, [r.student_id]: !ticks[r.student_id] })} />{r.name}</label>)}
                  </div>
                  <div className="flex items-center gap-2">
                    <Button size="sm" variant="subtle" onClick={() => { const all = roll.every((r) => ticks[r.student_id]); const t: Record<number, boolean> = {}; for (const r of roll) t[r.student_id] = !all; setTicks(t); }}>Tick all</Button>
                    <Button size="sm" disabled={pending} onClick={() => run(() => markAttendance(s.id, roll.filter((r) => ticks[r.student_id]).map((r) => r.student_id)), (r) => { if (r.ok) setOpen(null); })}>Save attendance</Button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </CardBody>
      </Card>
      {d.manage && (
        <Card>
          <CardHeader title="Add a session" />
          <CardBody>
            <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); run(() => saveSession(null, c.id, on, topic, hours), (r) => { if (r.ok) { setTopic(""); setHours(""); } }); }}>
              <Field label={<>Date<span className="text-down" aria-hidden> *</span></>} htmlFor="cc-son"><Input id="cc-son" type="date" required value={on} onChange={(e) => setOn(e.target.value)} /></Field>
              <Field label="Topic" htmlFor="cc-stopic"><Input id="cc-stopic" maxLength={200} value={topic} onChange={(e) => setTopic(e.target.value)} /></Field>
              <Field label="Hours" htmlFor="cc-shours"><Input id="cc-shours" className="w-20" inputMode="decimal" value={hours} onChange={(e) => setHours(e.target.value)} /></Field>
              <Button size="sm" type="submit" disabled={pending}>Add</Button>
            </form>
          </CardBody>
        </Card>
      )}
    </div>
  );
}

function Result({ d, pending, run, verifyBase }: P & { verifyBase: string }) {
  const c = d.course;
  const roll = d.rows.filter((r) => r.status === "enrolled");
  const [marks, setMarks] = useState<Record<number, string>>(() => Object.fromEntries(roll.map((r) => [r.id, r.marks == null ? "" : String(Number(r.marks))])));
  const [why, setWhy] = useState<Record<number, string>>({});
  const print = (id: number) => run(async () => {
    const r = await certificateData(id);
    if (!r.ok) return r;
    await downloadPdf(certPdf(r.data, `${verifyBase}${r.data.token}`));
    return { ok: true as const, message: "Downloaded." };
  });
  return (
    <Card>
      <CardHeader title="Marks and result" action={d.manage && <Button size="sm" disabled={pending || roll.length === 0} onClick={() => run(() => finishCourse(c.id))}>Finish the course</Button>} />
      <CardBody className="space-y-3 overflow-x-auto text-[13px]">
        <p className="text-ink-500">
          Pass rule: {[c.min_attendance != null ? `${Number(c.min_attendance)}% attendance` : null, c.pass_marks != null ? `${Number(c.pass_marks)} of ${Number(c.max_marks)} marks` : null].filter(Boolean).join(" and ") || "none, everyone who is in passes"}.
          {" "}Finishing decides each result and issues certificates{c.credits != null ? ` and ${Number(c.credits)} credits` : ""}. You can finish again after changing attendance or marks.
        </p>
        {roll.length === 0 ? <p className="text-ink-500">Nobody is in the course yet.</p> : (
          <table className="w-full min-w-[40rem]"><thead className="text-ink-500"><tr><th className={TH}>Student</th><th className={TH}>Attended</th>{c.max_marks != null && <th className={TH}>Marks (of {Number(c.max_marks)})</th>}<th className={TH}>Result</th><th className={TH}>Certificate</th></tr></thead>
            <tbody>{roll.map((r) => (
              <tr key={r.id} className="border-t border-hair">
                <td className={TD}>{r.name}</td>
                <td className={`${TD} tabular`}>{r.held ? `${r.present_count} of ${r.held} (${Number(r.pct)}%)` : "-"}</td>
                {c.max_marks != null && <td className={TD}>{d.manage ? <input aria-label={`Marks of ${r.name}`} inputMode="decimal" className="h-7 w-20 rounded-[6px] border border-[#d6d9d8] px-2 tabular" value={marks[r.id] ?? ""} onChange={(e) => setMarks({ ...marks, [r.id]: e.target.value })} /> : (r.marks ?? "-")}</td>}
                <td className={`${TD} ${r.result === "pass" ? "text-up" : r.result === "fail" ? "text-down" : "text-ink-500"}`}>{r.result === "pass" ? "Passed" : r.result === "fail" ? "Not passed" : "Not decided"}</td>
                <td className={TD}>
                  {r.cert_id && !r.cert_revoked ? (
                    <span className="inline-flex flex-wrap items-center gap-1.5">
                      <span>{r.cert_number}</span>
                      <Button size="sm" variant="ghost" disabled={pending} onClick={() => print(r.cert_id!)}>PDF</Button>
                      {d.manage && <>
                        <input aria-label={`Reason to withdraw the certificate of ${r.name}`} placeholder="Reason, to withdraw" className="h-7 w-32 rounded-[6px] border border-[#d6d9d8] px-2" value={why[r.id] ?? ""} onChange={(e) => setWhy({ ...why, [r.id]: e.target.value })} />
                        <Button size="sm" variant="ghost" disabled={pending || (why[r.id] ?? "").trim().length < 3} onClick={() => run(() => revokeCertificate(r.cert_id!, why[r.id] ?? ""))}>Withdraw</Button></>}
                    </span>
                  ) : r.cert_revoked ? <span className="text-down">Withdrawn</span> : "-"}
                </td>
              </tr>))}</tbody></table>
        )}
        {d.manage && c.max_marks != null && roll.length > 0 && (
          <Button size="sm" variant="subtle" disabled={pending} onClick={() => run(() => saveMarks(c.id, roll.map((r) => ({ enrolment_id: r.id, marks: marks[r.id] ?? "" }))))}>Save marks</Button>
        )}
      </CardBody>
    </Card>
  );
}
