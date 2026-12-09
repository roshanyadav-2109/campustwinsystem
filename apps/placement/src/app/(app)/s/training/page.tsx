import { requireStudent } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtDate, todayIST } from "@/lib/format";
import { istShort } from "@/lib/drive";
import { ENROL_STATUS, TRAINING_KIND, TRAINING_MODE, TRAINING_STATUS } from "@/lib/tests";
import { PageHeader, Section, Empty, Status, inputBase, btnPrimary, btnGhost, btnQuiet } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { checkIn, joinTraining } from "./actions";

export const metadata = { title: "Training" };
export const dynamic = "force-dynamic";

type T = { id: number; name: string; kind: string; trainer: string | null; description: string | null; mode: string; venue_or_link: string | null; starts_on: string | null;
  ends_on: string | null; schedule: string | null; capacity: number | null; self_enrol: boolean; status: string };
type E = { training_id: number; status: string };
type S = { id: number; training_id: number; starts_at: string; topic: string | null };
type C = { training_id: number; token: string; issued_at: string; revoked_at: string | null };

export default async function StudentTraining({ searchParams }: { searchParams: Promise<{ code?: string }> }) {
  const c = await requireStudent();
  // a scanned session QR opens this page with the code filled in; the student still presses Check in
  const scanned = String((await searchParams).code ?? "").toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, 24);
  const L = loose(c.db);
  const [tr, en, se, ce] = await Promise.all([
    L.from("training").select("id, name, kind, trainer, description, mode, venue_or_link, starts_on, ends_on, schedule, capacity, self_enrol, status").eq("org_id", c.org.id).neq("status", "cancelled").order("starts_on", { ascending: false }).limit(100),
    L.from("enrolment").select("training_id, status").eq("org_id", c.org.id).eq("student_id", c.studentId),
    L.from("training_session").select("id, training_id, starts_at, topic").eq("org_id", c.org.id).gte("starts_at", `${todayIST()}T00:00:00+05:30`).order("starts_at").limit(50),
    L.from("training_certificate").select("training_id, token, issued_at, revoked_at").eq("org_id", c.org.id).eq("student_id", c.studentId),
  ]);
  const ts = (tr.data ?? []) as T[];
  const mine = new Map(((en.data ?? []) as E[]).map((e) => [e.training_id, e.status]));
  const sessions = (se.data ?? []) as S[];
  const certs = new Map(((ce.data ?? []) as C[]).map((x) => [x.training_id, x]));
  const name = new Map(ts.map((t) => [t.id, t.name]));
  return (
    <div className="max-w-[900px] space-y-4">
      <PageHeader title="Training" sub="Programmes from your placement office. Scan the QR code shown in class, or type its code, to be marked present." />
      <Section title="Check in">
        <ActionForm action={checkIn} reset className="flex flex-wrap items-end gap-3">
          <label className="inline-flex items-center gap-1.5 text-[12.5px] text-cx-muted">Check-in code <input name="code" required maxLength={24} autoComplete="off" defaultValue={scanned} placeholder="Code from the session" aria-label="Check-in code" className={inputBase + " w-56 uppercase tracking-wider"} /></label>
          <Submit className={btnPrimary} pending="Checking">Check in</Submit>
        </ActionForm>
      </Section>
      {sessions.length > 0 && (
        <Section title="Your next sessions" flush>
          <ul className="divide-y divide-cx-line">{sessions.map((s) => <li key={s.id} className="px-5 py-2.5 text-[13.5px]">{istShort(s.starts_at)} · {name.get(s.training_id) ?? "Training"}{s.topic ? ` · ${s.topic}` : ""}</li>)}</ul>
        </Section>
      )}
      <Section title="Programmes" flush>
        {ts.length ? (
          <ul className="divide-y divide-cx-line">
            {ts.map((t) => {
              const st = mine.get(t.id);
              const cert = certs.get(t.id);
              return (
                <li key={t.id} className="px-5 py-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="text-[14px] font-medium text-cx-text">{t.name} {st && <Status tone={st === "waitlisted" ? "warn" : st === "withdrawn" ? "off" : "ok"}>{ENROL_STATUS[st] ?? st}</Status>}</p>
                      <p className="text-[12.5px] text-cx-muted">{TRAINING_KIND[t.kind] ?? t.kind} · {TRAINING_MODE[t.mode] ?? t.mode} · {TRAINING_STATUS[t.status] ?? t.status}
                        {t.starts_on ? ` · ${[fmtDate(t.starts_on), fmtDate(t.ends_on)].filter(Boolean).join(" to ")}` : ""}{t.trainer ? ` · ${t.trainer}` : ""}</p>
                      {t.schedule && <p className="text-[13px] text-cx-text-2">{t.schedule}{t.venue_or_link ? ` · ${t.venue_or_link}` : ""}</p>}
                      {t.description && <p className="mt-1 whitespace-pre-line text-[13px] text-cx-text-2">{t.description}</p>}
                      {cert && <p className="mt-1 text-[13px]">{cert.revoked_at ? "Certificate revoked." : <>Certificate issued. Anyone can check it at <span className="font-mono">/t/{cert.token}</span></>}</p>}
                    </div>
                    {t.status !== "completed" && t.self_enrol && (!st || st === "withdrawn") && <ActionForm action={joinTraining}><input type="hidden" name="id" value={t.id} /><input type="hidden" name="join" value="1" /><Submit className={btnGhost}>Enrol</Submit></ActionForm>}
                    {(st === "enrolled" || st === "waitlisted") && t.status !== "completed" && <ActionForm action={joinTraining}><input type="hidden" name="id" value={t.id} /><input type="hidden" name="join" value="0" /><Submit className={btnQuiet}>Leave</Submit></ActionForm>}
                  </div>
                </li>
              );
            })}
          </ul>
        ) : <Empty>No training programmes yet.</Empty>}
      </Section>
    </div>
  );
}
