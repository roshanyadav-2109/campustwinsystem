import { requireHead } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtWhen } from "@/lib/format";
import { DATA_REQUEST_KIND, DATA_REQUEST_STATUS } from "@/lib/consent";
import { EMAIL_OFF_NOTE } from "@/lib/notify";
import { PageHeader, Section, Empty, Status, Table, td, inputBase, inputCls, labelCls, btnPrimary, btnGhost, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { decideRequest, saveMail, savePrivacy } from "./actions";

export const metadata = { title: "Privacy and data" };
export const dynamic = "force-dynamic";

type Setting = { notice: string | null; notice_version: string; breach_contact: string | null; retention_months: number; auto_erase: boolean };
type Req = { id: number; student_id: number; kind: string; status: string; reason: string | null; decision_note: string | null; created_at: string };
const TABLES = ["student", "academic_term", "company", "contact", "interaction", "job", "drive", "round", "application", "round_result", "offer", "internship",
  "training", "enrolment", "test", "test_attempt", "consent", "recruiter_user", "outcome"];

export default async function OfficePrivacy() {
  const c = await requireHead();
  const L = loose(c.db);
  const [set, reqs, consent, mail] = await Promise.all([
    L.from("privacy_setting").select("notice, notice_version, breach_contact, retention_months, auto_erase").eq("org_id", c.org.id).maybeSingle(),
    L.from("data_request").select("id, student_id, kind, status, reason, decision_note, created_at").eq("org_id", c.org.id).order("id", { ascending: false }).limit(100),
    L.from("consent").select("scope, status").eq("org_id", c.org.id).limit(20000),
    L.from("mail_setting").select("from_name, reply_to").eq("org_id", c.org.id).maybeSingle(),
  ]);
  const s = (set.data ?? { notice: null, notice_version: "v1", breach_contact: null, retention_months: 36, auto_erase: false }) as Setting;
  const rs = (reqs.data ?? []) as Req[];
  const sIds = [...new Set(rs.map((r) => r.student_id))];
  const studs = sIds.length ? await L.from("student").select("id, full_name, roll_number").in("id", sIds) : { data: [] };
  const who = new Map(((studs.data ?? []) as { id: number; full_name: string; roll_number: string }[]).map((x) => [x.id, `${x.full_name} (${x.roll_number})`]));
  const log = (consent.data ?? []) as { scope: string; status: string }[];
  const count = (sc: string, st: string) => log.filter((x) => x.scope === sc && x.status === st).length;
  return (
    <div className="space-y-4">
      <PageHeader title="Privacy and data" sub="Your notice to students, their consent per drive, their requests for a copy or erasure, retention and exports (Digital Personal Data Protection Act 2023). Have your counsel review the wording." />
      <Section title="Requests from students" flush>
        {rs.length ? (
          <Table head={[{ label: "Student" }, { label: "Asks for" }, { label: "Reason" }, { label: "When" }, { label: "Status" }, { label: "" }]}>
            {rs.map((r) => (
              <tr key={r.id}><td className={td}>{who.get(r.student_id) ?? "Student"}</td><td className={td}>{DATA_REQUEST_KIND[r.kind] ?? r.kind}</td><td className={td}>{r.reason ?? ""}</td>
                <td className={td}>{fmtWhen(r.created_at)}</td><td className={td}><Status tone={r.status === "open" ? "warn" : r.status === "done" ? "ok" : "off"}>{DATA_REQUEST_STATUS[r.status] ?? r.status}</Status>{r.decision_note ? <div className="text-[12.5px] text-cx-muted">{r.decision_note}</div> : null}</td>
                <td className={td}>{r.status === "open" && (
                  <ActionForm action={decideRequest} className="flex flex-wrap gap-2"><input type="hidden" name="id" value={r.id} />
                    <input name="note" placeholder="Note (needed to refuse)" aria-label="Note" className={inputBase + " w-44"} />
                    <button name="approve" value="1" className={btnPrimary}>{r.kind === "erase" ? "Erase now" : "Mark done"}</button>
                    <button name="approve" value="0" className={btnGhost}>Refuse</button></ActionForm>)}</td></tr>
            ))}
          </Table>
        ) : <Empty>No requests.</Empty>}
        <p className="border-t border-cx-line px-5 py-3 text-[12.5px] text-cx-muted">Erasure removes the student&apos;s name, contact, date of birth, marks, documents, resumes and profile. Programme, batch, campus, status and application and offer counts stay, without the name, so your NIRF and NAAC numbers remain true. A copy of data: students download it themselves from their privacy page.</p>
      </Section>
      <Section title="Consent given by students" desc="Every change is kept. The latest choice per drive decides what recruiters see.">
        <p className="text-[13.5px] text-cx-text-2">Profile sharing: {count("profile_share", "granted")} given, {count("profile_share", "withdrawn")} withdrawn · Resume: {count("resume_share", "granted")} given, {count("resume_share", "withdrawn")} withdrawn · Contact: {count("contact_share", "granted")} given, {count("contact_share", "withdrawn")} withdrawn.</p>
      </Section>
      <Section title="Notice and retention">
        <ActionForm action={savePrivacy} className="space-y-3">
          <div><label htmlFor="pn" className={labelCls}>Privacy notice shown to students (version {s.notice_version})</label><textarea id="pn" name="notice" rows={8} maxLength={8000} defaultValue={s.notice ?? ""} className={inputCls} /></div>
          <label className="flex items-center gap-2 text-[13.5px]"><input type="checkbox" name="bump" value="1" />This is a new version (consent given from now on records the new version)</label>
          <div className="grid gap-3 md:grid-cols-3">
            <div><label htmlFor="pb" className={labelCls}>Contact for data concerns</label><input id="pb" name="breach" maxLength={200} defaultValue={s.breach_contact ?? ""} className={inputCls} /></div>
            <div><label htmlFor="pr" className={labelCls}>Keep data after the batch leaves (months)</label><input id="pr" name="retention" type="number" min={12} max={240} defaultValue={s.retention_months} className={inputCls} /></div>
            <label className="flex items-center gap-2 pt-6 text-[13.5px]"><input type="checkbox" name="auto_erase" value="1" defaultChecked={s.auto_erase} />Erase automatically after that</label>
          </div>
          <Submit className={btnPrimary}>Save</Submit>
        </ActionForm>
      </Section>
      <Section title="Export everything" desc="One table at a time as JSON (500 rows a file; add &after=<last id> for the next file). Each export is recorded in the access log.">
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-[13.5px]">{TABLES.map((t) => <a key={t} href={`/api/data-export?table=${t}`} className={linkCls}>{t}</a>)}</div>
      </Section>
      <Section title="Email" desc={EMAIL_OFF_NOTE}>
        <ActionForm action={saveMail} className="grid gap-3 md:grid-cols-3">
          <div><label htmlFor="mf" className={labelCls}>Sender name (for later)</label><input id="mf" name="from" maxLength={120} defaultValue={mail.data?.from_name ?? ""} className={inputCls} /></div>
          <div><label htmlFor="mr" className={labelCls}>Reply-to address</label><input id="mr" name="reply" type="email" defaultValue={mail.data?.reply_to ?? ""} className={inputCls} /></div>
          <div className="flex items-end"><Submit className={btnGhost}>Save</Submit></div>
        </ActionForm>
      </Section>
    </div>
  );
}
