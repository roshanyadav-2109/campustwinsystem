"use client";
// Certification courses as a student uses them (0996): what can be joined now, the student's own courses, and the certificates.
// The page a coordinator runs a course from is manage.tsx.
import { Btn, Note, PageHead } from "@/ui/parts";
import { Icon, Sign } from "@/ui/kit";
import { FactBlocks, Facts, None, Records, useClosePanel } from "@/components/student/record-list";
import { downloadPdf } from "@/lib/pdf";
import { applyFor, withdraw, certificateData } from "@/app/dashboard/certification-courses/actions";
import { creditCertificateLink } from "@/app/dashboard/courses/cbcs-actions";
import { useRun } from "./shared";
import { certPdf } from "./cert-pdf";
import { MODE, dmy, hrs, type CcCert, type CcCourse, type CcMine, type MoocRow } from "./types";
import { StaffName } from "@/ui/student-name";

const STATUS: Record<string, string> = { applied: "Waiting for the coordinator", waitlist: "On the waiting list", enrolled: "In the course", rejected: "Not accepted" };
const MOOC_STATUS: Record<string, string> = { pending: "With the office", approved: "Credits approved", rejected: "Not approved" };
const mark = (words: string, ok: boolean | null) => (ok === null ? words : <span className="kc-word"><Sign kind={ok ? "ok" : "no"} size={18} />{words}</span>);
const dates = (a: string | null, b: string | null) => (a ? `${dmy(a)}${b ? ` to ${dmy(b)}` : ""}` : "");
const fee = (n: number | null) => (n != null ? `₹${Number(n).toLocaleString("en-IN")}` : "No fee");
const joinWord = (c: CcCourse) => (c.seats_left != null && c.seats_left <= 0 ? "Join the waiting list" : c.approval === "auto" ? "Join" : "Apply");
const Say = ({ msg }: { msg: { ok: boolean; text: string } | null }) => msg && <Note ok={msg.ok}>{msg.text}</Note>;

export function StudentCertCourses({ available, mine, certs, mooc, verifyBase }: { available: CcCourse[]; mine: CcMine[]; certs: CcCert[]; mooc: MoocRow[]; verifyBase: string }) {
  const outside = mooc.filter((m) => m.has_file);
  const status = (m: CcMine) => (m.result === "pass" ? mark("Passed", true) : m.result === "fail" ? mark("Not passed", false) : m.status === "waitlist" && m.place ? `Waiting list, place ${m.place}` : m.status === "rejected" ? mark(STATUS.rejected, false) : STATUS[m.status]);
  const outsideStatus = (m: MoocRow) => mark(MOOC_STATUS[m.status] ?? m.status, m.status === "approved" ? true : m.status === "rejected" ? false : null);
  return (
    <div>
      <PageHead title="Certification courses"><Btn href="/dashboard/courses">Report an outside course</Btn></PageHead>
      <FactBlocks facts={[["Open for you", available.length], ["My courses", mine.length + mooc.length], ["Certificates", certs.length + outside.length]]} />
      <div className="space-y-9">
        <Records label="Open for you" title="Open for you" none="No course is open for you right now."
          columns={[{ label: "Course" }, { label: "Dates", width: "19%" }, { label: "Hours", width: "9%", wide: true }, { label: "Fee", width: "10%" }, { label: "Seats", width: "10%" }, { label: "Apply by", width: "11%" }, { label: "Join", width: "17%", wide: true }]}
          rows={available.map((c) => ({
            id: c.id, name: c.title,
            cells: [c.title, dates(c.starts_on, c.ends_on), hrs(c.hours), fee(c.fee), c.seats_left == null ? "No limit" : c.seats_left > 0 ? `${c.seats_left} left` : "Full", dmy(c.apply_by), <Join key="j" id={c.id} word={joinWord(c)} />],
            body: <><Facts facts={[["Department", c.department], ["Dates", dates(c.starts_on, c.ends_on)], ["Hours", hrs(c.hours)], ["Where", MODE[c.mode]], ["Coordinator", c.coordinator && <StaffName key="c" id={c.coordinator_id} name={c.coordinator} />], ["Fee", fee(c.fee)], ["Credits", c.credits != null && Number(c.credits)],
              ["Attendance", c.min_attendance != null && `${Number(c.min_attendance)}% needed`], ["Pass mark", c.pass_marks != null && `${Number(c.pass_marks)}/${Number(c.max_marks)}`], ["Seats left", c.seats_left == null ? "No limit" : c.seats_left > 0 ? c.seats_left : "Full"], ["Apply by", dmy(c.apply_by)]]} />
              {c.description && <p className="text-[14px] leading-[22px] text-ink-900">{c.description}</p>}</>,
            foot: <Join id={c.id} word={joinWord(c)} main />,
          }))} />
        <Records label="My courses" title="My courses" none="You haven't joined a certification course yet"
          columns={[{ label: "Course" }, { label: "Run by", width: "20%" }, { label: "Dates", width: "19%" }, { label: "Credits", width: "9%", wide: true }, { label: "Status", width: "23%" }]}
          rows={[
            ...mine.map((m) => ({
              id: `i${m.id}`, name: m.title, cells: [m.title, "The institution", dates(m.starts_on, m.ends_on), m.credits != null ? Number(m.credits) : "", <span key="s">{status(m)}</span>],
              body: (
                <>
                  <Facts facts={[["Status", status(m)], ["Reason", m.status === "rejected" && m.note], ["Dates", dates(m.starts_on, m.ends_on)], ["Hours", hrs(m.hours)], ["Where", MODE[m.mode]], ["Credits", m.credits != null && Number(m.credits)],
                    ["Attendance", m.status === "enrolled" && (m.held ? `${m.present}/${m.held} sessions, ${Number(m.pct)}%${m.min_attendance != null ? `, ${Number(m.min_attendance)}% needed` : ""}` : "No session has been marked yet")],
                    ["Marks", m.marks != null && `${Number(m.marks)}/${Number(m.max_marks)}${m.pass_marks != null ? `, pass mark ${Number(m.pass_marks)}` : ""}`]]} />
                  {m.status === "enrolled" && m.sessions.length > 0 && (
                    <table className="w-full" aria-label="Sessions"><thead><tr><th scope="col">Session</th><th scope="col">Topic</th><th scope="col">Me</th></tr></thead>
                      <tbody>{m.sessions.map((s, i) => <tr key={i}><th scope="row">{dmy(s.on_date)}</th><td>{s.topic}</td><td>{s.present == null ? "Not marked" : s.present ? "Present" : "Absent"}</td></tr>)}</tbody></table>
                  )}
                </>
              ),
              foot: m.cert_id || (m.result == null && ["applied", "waitlist", "enrolled"].includes(m.status)) ? (
                <div className="space-y-2">{m.cert_id && <Certificate id={m.cert_id} verifyBase={verifyBase} main />}{m.result == null && m.status !== "rejected" && <Withdraw id={m.id} />}</div>
              ) : undefined,
            })),
            ...mooc.map((m) => ({
              id: `m${m.id}`, name: m.course_name, cells: [m.course_name, m.platform, `Completed ${dmy(m.completed_on)}`, Number(m.credits), <span key="s">{outsideStatus(m)}</span>],
              body: <Facts facts={[["Status", outsideStatus(m)], ["Reason", m.status === "rejected" && m.note], ["Platform", m.platform], ["Provider", m.provider], ["Credits", Number(m.credits)], ["Score", m.grade], ["Completed", dmy(m.completed_on)]]} />,
              foot: m.has_file ? <Uploaded id={m.id} main /> : undefined,
            })),
          ]} />
        {certs.length + outside.length > 0 ? (
          <Records label="Certificates" title="Certificates"
            columns={[{ label: "Course" }, { label: "From", width: "22%" }, { label: "Number", width: "18%", wide: true }, { label: "Date", width: "14%" }, { label: "File", width: "17%", wide: true }]}
            rows={[
              ...certs.map((c) => ({ id: `c${c.id}`, name: c.title, cells: [c.title, "The institution", c.number, dmy(c.issued_on), <Certificate key="d" id={c.id} verifyBase={verifyBase} />],
                body: <Facts facts={[["Number", c.number], ["Hours", hrs(c.hours)], ["Issued", dmy(c.issued_on)], ["Check", <a key="v" href={`/verify/${c.token}`} className="underline underline-offset-3">See that it is genuine</a>]]} />, foot: <Certificate id={c.id} verifyBase={verifyBase} main /> })),
              ...outside.map((m) => ({ id: `m${m.id}`, name: m.course_name, cells: [m.course_name, `${m.platform}, added by you`, "", dmy(m.completed_on), <Uploaded key="o" id={m.id} />],
                body: <Facts facts={[["Platform", m.platform], ["Completed", dmy(m.completed_on)], ["Added by", "You"]]} />, foot: <Uploaded id={m.id} main /> })),
            ]} />
        ) : <section><h2 className="t-h2 mb-3 text-ink-900">Certificates</h2><None art="no-certificates">No certificate yet</None></section>}
      </div>
    </div>
  );
}

const wrap = (main?: boolean) => (main ? "block space-y-2" : "inline-flex flex-wrap items-center gap-2");

function Join({ id, word, main }: { id: number; word: string; main?: boolean }) {
  const { pending, msg, run } = useRun();
  return <span className={wrap(main)}><Btn kind={main ? "primary" : "secondary"} size={main ? 32 : 28} className={main ? "w-full" : ""} disabled={pending} onClick={() => run(() => applyFor(id))}>{pending ? "Sending" : word}</Btn><Say msg={msg} /></span>;
}

function Withdraw({ id }: { id: number }) {
  const { pending, msg, run } = useRun();
  const close = useClosePanel();
  return <span className={wrap(true)}><Btn kind="danger" disabled={pending} onClick={() => run(() => withdraw(id), (r) => { if (r.ok) close(); })}>{pending ? "Withdrawing" : "Withdraw"}</Btn><Say msg={msg} /></span>;
}

function Certificate({ id, verifyBase, main }: { id: number; verifyBase: string; main?: boolean }) {
  const { pending, msg, run } = useRun();
  const get = () => run(async () => {
    const r = await certificateData(id);
    if (!r.ok) return r;
    await downloadPdf(certPdf(r.data, `${verifyBase}${r.data.token}`));
    return { ok: true as const, message: "Downloaded." };
  });
  return <span className={wrap(main)}><Btn kind={main ? "primary" : "secondary"} size={main ? 32 : 28} icon="download-simple" className={main ? "w-full" : ""} disabled={pending} onClick={get}>{pending ? "Preparing" : main ? "Download the certificate" : "Download"}</Btn>{(main || !msg?.ok) && <Say msg={msg} />}</span>;
}

function Uploaded({ id, main }: { id: number; main?: boolean }) {
  const { pending, msg, run } = useRun();
  const open = () => run(async () => { const x = await creditCertificateLink(id); if (x.ok) window.open(x.url, "_blank", "noopener"); return x.ok ? { ok: true as const, message: "Opened." } : { ok: false as const, error: x.error }; });
  return <span className={wrap(main)}><Btn kind={main ? "primary" : "secondary"} size={main ? 32 : 28} className={main ? "w-full" : ""} disabled={pending} onClick={open}><Icon name="file-text" size={18} />{main ? "Open the certificate" : "Open"}</Btn>{(main || !msg?.ok) && <Say msg={msg} />}</span>;
}
