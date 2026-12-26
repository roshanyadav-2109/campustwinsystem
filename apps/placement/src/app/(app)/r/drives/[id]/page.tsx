import Link from "next/link";
import { notFound } from "next/navigation";
import { requireRecruiter } from "@/lib/context";
import { loose } from "@/lib/loose";
import { APP_STATUS, ROUND_KIND, ROUND_MODE, RESULT_LABEL, appTone, istShort } from "@/lib/drive";
import { FIELD_LABEL, fieldText, type Applicant } from "@/lib/recruiter";
import { PageHeader, Section, Empty, Status, Table, td, linkCls, inputBase, inputCls, labelCls, btnPrimary, btnGhost } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { DriveFeedback, type Feedback } from "@/components/drive-feedback";
import { saveDriveFeedback } from "@/lib/feedback-actions";
import { FillBlank, SelectAll } from "@/components/bulk";
import { postResults, proposeSlot, shortlist } from "../../actions";

export const metadata = { title: "Drive" };
export const dynamic = "force-dynamic";

type Slot = { id: number; application_id: number; name: string | null; starts_at: string; ends_at: string; meet_url: string | null; status: string; approved: boolean; proposed_by: string };
type Round = { id: number; seq: number; name: string; kind: string; mode: string; starts_at: string | null; venue: string | null; meet_url: string | null; status: string; results: number; slots: Slot[] };
type Home = { can: { results: boolean; slots: boolean } };
const STATUSES = ["registered", "shortlisted", "rejected", "offered", "joined", "no_show"];

export default async function RecruiterDrive({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ status?: string }> }) {
  const c = await requireRecruiter();
  const { id } = await params;
  const sp = await searchParams;
  const drive = Number(id);
  if (!Number.isInteger(drive) || drive <= 0) notFound();
  const status = sp.status && STATUSES.includes(sp.status) ? sp.status : null;
  const L = loose(c.db);
  const [apps, rounds, home] = await Promise.all([
    L.rpc("r_applicants", { p_org: c.org.id, p_drive: drive, p_status: status, p_limit: 500, p_offset: 0 }),
    L.rpc("r_rounds", { p_org: c.org.id, p_drive: drive }),
    L.rpc("r_home", { p_org: c.org.id }),
  ]);
  if (apps.error) notFound();
  const feedback = await L.rpc("drive_feedback_get", { p_org: c.org.id, p_drive: drive });
  const fields = ((apps.data?.fields ?? []) as string[]).filter((f) => f !== "resume");
  const rows = (apps.data?.rows ?? []) as Applicant[];
  const rs = (rounds.data ?? []) as Round[];
  const can = ((home.data ?? { can: { results: false, slots: false } }) as Home).can;
  const live = rows.filter((a) => a.status === "registered" || a.status === "shortlisted");
  return (
    <div className="space-y-4">
      <PageHeader title="Applicants" sub="Only students who agreed to share with your company for this drive are listed. Every view is recorded.">
        <a href={`/r/export/${drive}`} className={btnGhost}>Download CSV</a>
      </PageHeader>
      <form className="flex flex-wrap gap-2">
        <select name="status" defaultValue={status ?? ""} className={inputBase}><option value="">Every stage</option>{STATUSES.map((s) => <option key={s} value={s}>{APP_STATUS[s] ?? s}</option>)}</select>
        <button className={btnGhost}>Show</button>
      </form>
      <Section title={`Applicants (${rows.length})`} flush>
        {rows.length ? (
          <ActionForm action={shortlist}>
            <Table head={[{ label: <SelectAll name="app" /> }, ...fields.map((f) => ({ label: FIELD_LABEL[f] ?? f })), { label: "Job" }, { label: "Resume" }, { label: "Stage" }]}>
              {rows.map((a) => (
                <tr key={a.application_id}>
                  <td className={td}><input type="checkbox" name="app" value={a.application_id} aria-label="Select" disabled={a.status === "offered" || a.status === "joined"} /></td>
                  {fields.map((f, i) => <td key={f} className={td}>{i === 0 ? <Link href={`/r/applicants/${a.application_id}`} className={linkCls}>{fieldText(a, f) || "Applicant"}</Link> : fieldText(a, f)}</td>)}
                  <td className={td}>{a.job}</td>
                  <td className={td}>{a.resume ? <Link href={`/r/applicants/${a.application_id}#resume`} className={linkCls}>{a.resume === "file" ? "PDF" : "View"}</Link> : ""}</td>
                  <td className={td}><Status tone={appTone(a.status)}>{APP_STATUS[a.status] ?? a.status}</Status></td>
                </tr>
              ))}
            </Table>
            <div className="flex flex-wrap items-end gap-3 border-t border-cx-line p-4">
              <div><label htmlFor="st" className={labelCls}>Ticked applicants</label>
                <select id="st" name="status" className={inputBase}><option value="shortlisted">Shortlist</option><option value="rejected">Not taking forward</option></select></div>
              <div className="min-w-[240px] flex-1"><label htmlFor="rs" className={labelCls}>Reason (needed when not taking forward)</label><input id="rs" name="reason" maxLength={300} className={inputCls} /></div>
              <Submit className={btnPrimary}>Apply</Submit>
            </div>
          </ActionForm>
        ) : <Empty>No applicants to show yet.</Empty>}
      </Section>
      {rs.map((r) => (
        <Section key={r.id} title={`Round ${r.seq}: ${r.name}`} desc={`${ROUND_KIND[r.kind] ?? r.kind} · ${ROUND_MODE[r.mode] ?? r.mode}${r.starts_at ? ` · ${istShort(r.starts_at)}` : ""}${r.venue ? ` · ${r.venue}` : ""} · ${r.results} results recorded`} flush>
          {r.slots.length > 0 && (
            <Table head={[{ label: "Applicant" }, { label: "Time" }, { label: "Link" }, { label: "State" }]}>
              {r.slots.map((s) => (
                <tr key={s.id}><td className={td}>{s.name ?? "Applicant"}</td><td className={td}>{istShort(s.starts_at)}</td>
                  <td className={td}>{s.meet_url ? <a href={s.meet_url} className={linkCls} target="_blank" rel="noopener noreferrer">Join</a> : ""}</td>
                  <td className={td}><Status tone={s.approved ? "ok" : "warn"}>{s.approved ? "Confirmed" : "Waiting for the office"}</Status></td></tr>
              ))}
            </Table>
          )}
          {r.status === "scheduled" && can.slots && live.length > 0 && (
            <ActionForm action={proposeSlot} className="grid gap-3 border-t border-cx-line p-4 md:grid-cols-5">
              <input type="hidden" name="round" value={r.id} />
              <div className="md:col-span-2"><label htmlFor={`a${r.id}`} className={labelCls}>Applicant</label>
                <select id={`a${r.id}`} name="app" className={inputCls}>{live.map((a) => <option key={a.application_id} value={a.application_id}>{a.full_name ?? `Applicant ${a.application_id}`}</option>)}</select></div>
              <div><label htmlFor={`t${r.id}`} className={labelCls}>Start (India time)</label><input id={`t${r.id}`} name="start" type="datetime-local" required className={inputCls} /></div>
              <div><label htmlFor={`m${r.id}`} className={labelCls}>Minutes</label><input id={`m${r.id}`} name="minutes" type="number" min={5} max={480} defaultValue={30} className={inputCls} /></div>
              <div><label htmlFor={`u${r.id}`} className={labelCls}>Meeting link (optional)</label><input id={`u${r.id}`} name="url" type="url" placeholder="https://" className={inputCls} /></div>
              <div><Submit className={btnGhost}>Propose time</Submit></div>
            </ActionForm>
          )}
          {r.status !== "cancelled" && can.results && live.length > 0 && (
            <ActionForm action={postResults} className="border-t border-cx-line p-4">
              <input type="hidden" name="round" value={r.id} />
              <p className="mb-2 text-[13px] text-cx-muted">Leave blank to skip.</p>
              <div className="grid gap-2 md:grid-cols-2">
                {live.map((a) => (
                  <div key={a.application_id} className="flex items-center gap-2 text-[13.5px]">
                    <span className="min-w-[160px] flex-1">{a.full_name ?? `Applicant ${a.application_id}`}</span>
                    <select name={`res_${a.application_id}`} aria-label="Result" className={inputBase} defaultValue=""><option value="">—</option>{Object.entries(RESULT_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
                    <input name={`score_${a.application_id}`} aria-label="Score" placeholder="Score" className={inputBase + " w-20"} />
                  </div>
                ))}
              </div>
              <div className="mt-3 flex flex-wrap gap-2"><FillBlank prefix="res_" value="pass">Blank ones: Cleared</FillBlank><Submit className={btnPrimary}>Save results</Submit></div>
            </ActionForm>
          )}
        </Section>
      ))}
      {!feedback.error && <DriveFeedback drive={drive} value={(feedback.data ?? null) as Feedback} save={saveDriveFeedback} editable />}
    </div>
  );
}
