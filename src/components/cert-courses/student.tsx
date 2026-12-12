"use client";
import { useState } from "react";
import Link from "next/link";
import { Card, CardBody } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { downloadPdf } from "@/lib/pdf";
import { applyFor, withdraw, certificateData } from "@/app/dashboard/certification-courses/actions";
import { creditCertificateLink } from "@/app/dashboard/courses/cbcs-actions";
import { Msg, useRun } from "./shared";
import { certPdf } from "./cert-pdf";
import { MODE, dmy, hrs, type CcCert, type CcCourse, type CcMine, type MoocRow } from "./types";

type Tab = "available" | "mine" | "certs";
const TABS: [Tab, string][] = [["available", "Available"], ["mine", "My courses"], ["certs", "Certificates"]];
const STATUS: Record<string, string> = { applied: "Waiting for the coordinator", waitlist: "On the waiting list", enrolled: "In the course", rejected: "Not accepted" };
const MOOC_STATUS: Record<string, string> = { pending: "With the office", approved: "Credits approved", rejected: "Not approved" };

export function StudentCertCourses({ available, mine, certs, mooc, verifyBase }: { available: CcCourse[]; mine: CcMine[]; certs: CcCert[]; mooc: MoocRow[]; verifyBase: string }) {
  const [tab, setTab] = useState<Tab>("available");
  const { pending, msg, run, setMsg } = useRun();
  const certMooc = mooc.filter((m) => m.has_file);
  const open = (id: number) => run(async () => {
    const x = await creditCertificateLink(id);
    if (x.ok) window.open(x.url, "_blank", "noopener");
    return x.ok ? { ok: true as const, message: "Opened." } : { ok: false as const, error: x.error };
  });
  const print = (id: number) => run(async () => {
    const r = await certificateData(id);
    if (!r.ok) return r;
    await downloadPdf(certPdf(r.data, `${verifyBase}${r.data.token}`));
    return { ok: true as const, message: "Downloaded." };
  });
  return (
    <div className="space-y-4">
      <div role="tablist" className="flex flex-wrap gap-1 border-b border-hair">
        {TABS.map(([k, l]) => (
          <button key={k} role="tab" type="button" aria-selected={tab === k} onClick={() => { setTab(k); setMsg(null); }}
            className={`-mb-px border-b-2 px-3 py-1.5 text-[13px] font-medium ${tab === k ? "border-ink-900 text-ink-900" : "border-transparent text-ink-500 hover:text-ink-900"}`}>{l}</button>
        ))}
      </div>
      <Msg msg={msg} />

      {tab === "available" && (
        <div className="space-y-3">
          {available.length === 0 && <Card><CardBody><p className="text-[13.5px] text-ink-500">No course is open for you right now.</p></CardBody></Card>}
          {available.map((c) => (
            <Card key={c.id}>
              <CardBody className="space-y-2">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[15px] font-medium text-ink-900">{c.title}</p>
                    <p className="mt-0.5 text-[12.5px] text-ink-500">
                      {[c.department, hrs(c.hours), MODE[c.mode], c.starts_on ? `${dmy(c.starts_on)}${c.ends_on ? ` to ${dmy(c.ends_on)}` : ""}` : null, c.coordinator ? `Coordinator ${c.coordinator}` : null].filter(Boolean).join(", ")}
                    </p>
                  </div>
                  <Button size="sm" disabled={pending} onClick={() => run(() => applyFor(c.id))}>{c.seats_left != null && c.seats_left <= 0 ? "Join the waiting list" : c.approval === "auto" ? "Join" : "Apply"}</Button>
                </div>
                {c.description && <p className="text-[13px] text-ink-700">{c.description}</p>}
                <p className="text-[12.5px] text-ink-700">
                  {[c.seats_left != null ? (c.seats_left > 0 ? `${c.seats_left} seat${c.seats_left === 1 ? "" : "s"} left` : "Full") : "No seat limit",
                    c.fee != null ? `Fee ₹${Number(c.fee).toLocaleString("en-IN")}` : "No fee", c.credits != null ? `${Number(c.credits)} credits` : null,
                    c.min_attendance != null ? `Needs ${Number(c.min_attendance)}% attendance` : null, c.pass_marks != null ? `Pass mark ${Number(c.pass_marks)} of ${Number(c.max_marks)}` : null,
                    c.apply_by ? `Apply by ${dmy(c.apply_by)}` : null].filter(Boolean).join(", ")}
                </p>
              </CardBody>
            </Card>
          ))}
          <p className="text-[13px] text-ink-700">Finished a SWAYAM, NPTEL or other online course? <Link href="/dashboard/courses" className="text-[#2a5ee0] hover:underline">Report it under Courses</Link> with your certificate and score.</p>
        </div>
      )}

      {tab === "mine" && (
        <div className="space-y-3">
          {mine.length === 0 && mooc.length === 0 && <Card><CardBody><p className="text-[13.5px] text-ink-500">You have no certification course yet. See Available.</p></CardBody></Card>}
          {mine.map((m) => (
            <Card key={m.id}>
              <CardBody className="space-y-2">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[15px] font-medium text-ink-900">{m.title} <span className="ml-1 text-[12px] font-normal text-ink-500">Run by the institution</span></p>
                    <p className="mt-0.5 text-[12.5px] text-ink-500">{[hrs(m.hours), MODE[m.mode], m.starts_on ? `${dmy(m.starts_on)}${m.ends_on ? ` to ${dmy(m.ends_on)}` : ""}` : null, m.credits != null ? `${Number(m.credits)} credits` : null].filter(Boolean).join(", ")}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className={`text-[13px] ${m.result === "pass" ? "text-up" : m.result === "fail" || m.status === "rejected" ? "text-down" : "text-ink-700"}`}>
                      {m.result === "pass" ? "Passed" : m.result === "fail" ? "Not passed" : m.status === "waitlist" && m.place ? `Waiting list, place ${m.place}` : STATUS[m.status]}
                    </span>
                    {m.cert_id && <Button size="sm" variant="subtle" disabled={pending} onClick={() => print(m.cert_id!)}>Certificate</Button>}
                    {m.result == null && ["applied", "waitlist", "enrolled"].includes(m.status) && <Button size="sm" variant="ghost" disabled={pending} onClick={() => run(() => withdraw(m.id))}>Withdraw</Button>}
                  </div>
                </div>
                {m.status === "rejected" && m.note && <p className="text-[12.5px] text-ink-700">{m.note}</p>}
                {m.status === "enrolled" && (
                  <div className="space-y-1 text-[13px] text-ink-700">
                    <p>
                      {m.held ? <>Attended {m.present} of {m.held} sessions ({Number(m.pct)}%){m.min_attendance != null ? `, ${Number(m.min_attendance)}% needed` : ""}</> : "No session has been marked yet"}
                      {m.marks != null ? `. Marks ${Number(m.marks)} of ${Number(m.max_marks)}${m.pass_marks != null ? `, pass mark ${Number(m.pass_marks)}` : ""}` : ""}
                    </p>
                    {m.sessions.length > 0 && (
                      <p className="text-[12.5px] text-ink-500">{m.sessions.map((s) => `${dmy(s.on_date)}${s.topic ? ` ${s.topic}` : ""}: ${s.present == null ? "not marked" : s.present ? "present" : "absent"}`).join("; ")}</p>
                    )}
                  </div>
                )}
              </CardBody>
            </Card>
          ))}
          {mooc.map((m) => (
            <Card key={`m${m.id}`}>
              <CardBody className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[15px] font-medium text-ink-900">{m.course_name} <span className="ml-1 text-[12px] font-normal text-ink-500">{m.platform}</span></p>
                  <p className="mt-0.5 text-[12.5px] text-ink-500">{[m.provider, `${Number(m.credits)} credits`, m.grade ? `Score ${m.grade}` : null, `Completed ${dmy(m.completed_on)}`].filter(Boolean).join(", ")}</p>
                </div>
                <span className={`text-[13px] ${m.status === "approved" ? "text-up" : m.status === "rejected" ? "text-down" : "text-ink-700"}`}>{MOOC_STATUS[m.status] ?? m.status}{m.status === "rejected" && m.note ? `: ${m.note}` : ""}</span>
              </CardBody>
            </Card>
          ))}
        </div>
      )}

      {tab === "certs" && (
        <Card>
          {certs.length === 0 && certMooc.length === 0 ? <CardBody><p className="text-[13.5px] text-ink-500">No certificate yet.</p></CardBody> : (
            <ul className="divide-y divide-hair">
              {certs.map((c) => (
                <li key={`c${c.id}`} className="flex flex-wrap items-center justify-between gap-3 px-6 py-3">
                  <div className="min-w-0">
                    <p className="text-[14px] font-medium text-ink-900">{c.title}</p>
                    <p className="mt-0.5 text-[12.5px] text-ink-500">No. {c.number}, {hrs(c.hours)}, issued {dmy(c.issued_on)} <a href={`/verify/${c.token}`} className="text-[#2a5ee0] hover:underline">Check</a></p>
                  </div>
                  <Button size="sm" variant="subtle" disabled={pending} onClick={() => print(c.id)}>Download PDF</Button>
                </li>
              ))}
              {certMooc.map((m) => (
                <li key={`m${m.id}`} className="flex flex-wrap items-center justify-between gap-3 px-6 py-3">
                  <div className="min-w-0">
                    <p className="text-[14px] font-medium text-ink-900">{m.course_name}</p>
                    <p className="mt-0.5 text-[12.5px] text-ink-500">{m.platform}, uploaded by you, completed {dmy(m.completed_on)}</p>
                  </div>
                  <Button size="sm" variant="ghost" disabled={pending} onClick={() => open(m.id)}>View</Button>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}
    </div>
  );
}
