import { notFound } from "next/navigation";
import { headers } from "next/headers";
import { qrSvg } from "@/lib/rounds-qr";
import { requireOffice } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtDate } from "@/lib/format";
import { istShort } from "@/lib/drive";
import { ENROL_STATUS, TRAINING_STATUS, audienceText } from "@/lib/tests";
import { PageHeader, Section, Empty, Status, Table, td, inputBase, inputCls, labelCls, btnPrimary, btnGhost, btnQuiet } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { TrainingForm, type Training } from "../form";
import { completeTraining, enrolRolls, markAttendance, openQr, removeSession, revokeCertificate, saveSession } from "../actions";

export const metadata = { title: "Training" };
export const dynamic = "force-dynamic";

type Session = { id: number; starts_at: string; ends_at: string; topic: string | null };
type Enrol = { id: number; student_id: number; status: string };
type Att = { session_id: number; student_id: number; present: boolean; how: string };
type Cert = { id: number; student_id: number; token: string; attendance_pct: number | null; issued_at: string; revoked_at: string | null };

export default async function OfficeTrainingOne({ params }: { params: Promise<{ id: string }> }) {
  const c = await requireOffice();
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) notFound();
  const L = loose(c.db);
  const [tr, ses, enr, att, cer, cos] = await Promise.all([
    L.from("training").select("*").eq("org_id", c.org.id).eq("id", id).maybeSingle(),
    L.from("training_session").select("id, starts_at, ends_at, topic").eq("training_id", id).order("starts_at"),
    L.from("enrolment").select("id, student_id, status").eq("training_id", id).order("enrolled_at").limit(2000),
    L.from("training_attendance").select("session_id, student_id, present, how").eq("org_id", c.org.id).limit(20000),
    L.from("training_certificate").select("id, student_id, token, attendance_pct, issued_at, revoked_at").eq("training_id", id).limit(2000),
    L.from("company").select("id, name").eq("org_id", c.org.id).order("name").limit(500),
  ]);
  const t = tr.data as Training | null;
  if (!t) notFound();
  const sessions = (ses.data ?? []) as Session[];
  const enrols = (enr.data ?? []) as Enrol[];
  const sIds = new Set(sessions.map((s) => s.id));
  const atts = ((att.data ?? []) as Att[]).filter((a) => sIds.has(a.session_id));
  const certs = (cer.data ?? []) as Cert[];
  const stuIds = [...new Set(enrols.map((e) => e.student_id))];
  const studs = stuIds.length ? await L.from("student").select("id, full_name, roll_number").in("id", stuIds.slice(0, 2000)) : { data: [] };
  const who = new Map(((studs.data ?? []) as { id: number; full_name: string; roll_number: string }[]).map((s) => [s.id, `${s.full_name} (${s.roll_number})`]));
  const live = enrols.filter((e) => e.status === "enrolled" || e.status === "completed");
  const present = new Set(atts.filter((a) => a.present).map((a) => `${a.session_id}:${a.student_id}`));
  const edit = c.isStaff && t.status !== "completed";
  return (
    <div className="space-y-4">
      <PageHeader title={t.name} sub={`${TRAINING_STATUS[t.status] ?? t.status} · ${audienceText(t.audience)} · ${[fmtDate(t.starts_on), fmtDate(t.ends_on)].filter(Boolean).join(" to ")}`}>
        {edit && <ActionForm action={completeTraining}><input type="hidden" name="training" value={t.id} /><Submit className={btnGhost} pending="Closing">Close and issue certificates</Submit></ActionForm>}
      </PageHeader>
      <Section title="Sessions" desc="Open a check-in code during a session; students enter it on their Training page within the time you choose." flush>
        {sessions.length ? (
          <ul className="divide-y divide-cx-line">
            {sessions.map((s) => (
              <li key={s.id} className="px-5 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[13.5px]">
                  <span className="font-medium text-cx-text">{istShort(s.starts_at)} to {istShort(s.ends_at)}{s.topic ? ` · ${s.topic}` : ""}</span>
                  {edit && <span className="flex gap-3">
                    <ActionForm action={openQr} className="flex items-center gap-2"><input type="hidden" name="id" value={s.id} /><input name="minutes" type="number" min={2} max={240} defaultValue={15} aria-label="Minutes" className={inputBase + " w-16"} /><Submit className={btnQuiet}>Make check-in code</Submit></ActionForm>
                    <ActionForm action={removeSession}><input type="hidden" name="id" value={s.id} /><Submit className={btnQuiet}>Remove</Submit></ActionForm>
                  </span>}
                </div>
                <SessionCode c={c} id={s.id} />
                {edit && live.length > 0 && (
                  <details className="mt-2"><summary className="cursor-pointer text-[13px] text-cx-link">Mark attendance by hand ({live.filter((e) => present.has(`${s.id}:${e.student_id}`)).length} present)</summary>
                    <ActionForm action={markAttendance} className="mt-2">
                      <input type="hidden" name="session" value={s.id} />
                      <div className="grid gap-1 md:grid-cols-3">{live.map((e) => <label key={e.student_id} className="flex items-center gap-2 text-[13px]"><input type="checkbox" name="present" value={e.student_id} defaultChecked={present.has(`${s.id}:${e.student_id}`)} />{who.get(e.student_id) ?? "Student"}</label>)}</div>
                      <div className="mt-2"><Submit className={btnGhost}>Save attendance</Submit></div>
                    </ActionForm>
                  </details>
                )}
              </li>
            ))}
          </ul>
        ) : <Empty>No sessions yet.</Empty>}
        {edit && (
          <ActionForm action={saveSession} reset className="grid gap-3 border-t border-cx-line p-4 md:grid-cols-4">
            <input type="hidden" name="training" value={t.id} />
            <div><label htmlFor="ss" className={labelCls}>Starts (India time)</label><input id="ss" name="starts" type="datetime-local" required className={inputCls} /></div>
            <div><label htmlFor="se" className={labelCls}>Ends</label><input id="se" name="ends" type="datetime-local" required className={inputCls} /></div>
            <div><label htmlFor="st" className={labelCls}>Topic</label><input id="st" name="topic" maxLength={200} className={inputCls} /></div>
            <div className="flex items-end"><Submit className={btnPrimary}>Add session</Submit></div>
          </ActionForm>
        )}
      </Section>
      <Section title={`Students (${enrols.length})`} flush>
        {enrols.length ? (
          <Table head={[{ label: "Student" }, { label: "Attended", right: true }, { label: "Status" }]}>
            {enrols.map((e) => (
              <tr key={e.id}><td className={td}>{who.get(e.student_id) ?? "Student"}</td><td className={td + " text-right"}>{sessions.filter((s) => present.has(`${s.id}:${e.student_id}`)).length} / {sessions.length}</td>
                <td className={td}><Status tone={e.status === "completed" || e.status === "enrolled" ? "ok" : e.status === "waitlisted" ? "warn" : "off"}>{ENROL_STATUS[e.status] ?? e.status}</Status></td></tr>
            ))}
          </Table>
        ) : <Empty>No one enrolled yet.</Empty>}
        {edit && (
          <ActionForm action={enrolRolls} reset className="flex flex-wrap items-end gap-3 border-t border-cx-line p-4">
            <input type="hidden" name="training" value={t.id} />
            <div className="min-w-[280px] flex-1"><label htmlFor="er" className={labelCls}>Enrol by roll number (comma or one per line)</label><textarea id="er" name="rolls" required rows={2} className={inputCls} /></div>
            <Submit className={btnGhost}>Enrol</Submit>
          </ActionForm>
        )}
      </Section>
      {certs.length > 0 && (
        <Section title="Certificates" desc="Anyone can check a certificate at the address shown; it gives the name, training and whether it is valid." flush>
          <Table head={[{ label: "Student" }, { label: "Attendance", right: true }, { label: "Check address" }, { label: "" }]}>
            {certs.map((x) => (
              <tr key={x.id}><td className={td}>{who.get(x.student_id) ?? "Student"}</td><td className={td + " text-right"}>{x.attendance_pct ?? ""}%</td>
                <td className={td + " font-mono text-[12px]"}>/t/{x.token}</td>
                <td className={td}>{x.revoked_at ? <Status tone="bad">Revoked</Status> : c.isStaff && (
                  <ActionForm action={revokeCertificate} className="flex gap-2"><input type="hidden" name="id" value={x.id} /><label className="inline-flex items-center gap-1.5 text-[12.5px] text-cx-muted">Reason <input name="reason" required placeholder="Reason" aria-label="Reason" className={inputBase + " w-32"} /></label><Submit className={btnQuiet}>Revoke</Submit></ActionForm>)}</td></tr>
            ))}
          </Table>
        </Section>
      )}
      {c.isStaff && <Section title="Details"><TrainingForm t={t} companies={(cos.data ?? []) as { id: number; name: string }[]} /></Section>}
    </div>
  );
}

// The live check-in code of one session (plc.training_session_code: office only; students never read codes).
async function SessionCode({ c, id }: { c: Awaited<ReturnType<typeof requireOffice>>; id: number }) {
  if (!c.isStaff) return null;
  const { data } = await loose(c.db).rpc("training_session_code", { p_org: c.org.id, p_id: id });
  const v = data as { code: string; until: string } | null;
  if (!v?.code) return null;
  // the same code as a QR image to show on the projector: a phone camera opens the student's Training page with the code filled in
  const host = (await headers()).get("host") ?? "";
  const link = `${host.startsWith("localhost") ? "http" : "https"}://${host}/s/training?code=${encodeURIComponent(v.code)}`;
  return (
    <div className="mt-1 text-[13.5px]">
      <p>Check-in code <span className="select-all rounded bg-cx-bg px-2 py-0.5 font-mono text-[15px] tracking-wider text-cx-text">{v.code}</span> <span className="text-cx-muted">until {istShort(v.until)}</span></p>
      {host && <div className="mt-2 inline-block rounded-md border border-cx-line bg-white p-2" dangerouslySetInnerHTML={{ __html: qrSvg(link, 200, "Training check-in code") }} />}
    </div>
  );
}
