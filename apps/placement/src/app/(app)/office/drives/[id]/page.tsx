import Link from "next/link";
import { notFound } from "next/navigation";
import { headers } from "next/headers";
import { requireOffice } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtDate } from "@/lib/format";
import { APP_STATUS, DRIVE_KIND, DRIVE_STATUS, JOB_STATUS, MEET_LABEL, PUBLIC_MODE, RESULT_LABEL, ROUND_KIND, ROUND_MODE, appTone, ctcText, driveTone, istShort, istValue, jobTone } from "@/lib/drive";
import { PageHeader, Section, Empty, Status, Table, td, linkCls, inputBase, inputCls, labelCls, btnGhost, btnPrimary, btnDanger, btnQuiet } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { DriveFeedback, type Feedback } from "@/components/drive-feedback";
import { saveDriveFeedback } from "@/lib/feedback-actions";
import { DriveForm, type DriveRow } from "@/components/drive-form";
import { RoundForm, type RoundRow } from "@/components/round-form";
import { RoundSheet } from "@/components/round-sheet";
import { FillBlank, SelectAll } from "@/components/bulk";
import { advanceRound, cancelSlot, copyRounds, externalStatus, gridResults, makeSlots, moveSlot, roundResults, saveDrive, saveRound, setDriveStatus, setRoundStatus } from "../actions";

export const metadata = { title: "Drive" };
export const dynamic = "force-dynamic";

type Round = RoundRow & { id: number; seq: number; name: string; kind: string; mode: string; status: string; meet_url: string | null; meet_error: string | null; elimination: boolean };
type App = { id: number; job: string; full_name: string; roll_number: string; programme: string | null; status: string };
type Slot = { id: number; round_id: number; application_id: number; starts_at: string; ends_at: string; panel: string | null; meet_url: string | null; meet_error: string | null; status: string; approved: boolean; proposed_by: string };
type Ext = { id: number; full_name: string; email: string; phone: string | null; college: string; programme: string | null; batch_year: number | null; cgpa: number | null; status: string };

const NEXT: Record<string, [string, string][]> = {
  planned: [["registration_open", "Open registration"]],
  registration_open: [["in_progress", "Close registration"]],
  in_progress: [["registration_open", "Reopen registration"], ["completed", "Mark completed"]],
};

// the results list opens by itself once the round has started
const started = (iso: string | null | undefined) => !!iso && Date.parse(iso) <= Date.now();

export default async function DrivePage({ params }: { params: Promise<{ id: string }> }) {
  const c = await requireOffice();
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) notFound();
  const L = loose(c.db);
  const { data: d } = await L.from("drive").select("*").eq("id", id).eq("org_id", c.org.id).maybeSingle();
  if (!d) notFound();
  const [co, jobs, rounds, apps, conn] = await Promise.all([
    L.from("company").select("id, name").eq("id", d.company_id).maybeSingle(),
    L.from("job").select("id, title, kind, status, ctc_min, ctc_max, stipend").eq("drive_id", id).order("title"),
    L.from("round").select("*").eq("drive_id", id).order("seq"),
    c.isStaff || c.isFaculty ? L.rpc("applications_list", { p_org: c.org.id, p_drive: id, p_limit: 500 }) : Promise.resolve({ data: [] }),
    L.from("meeting_conn").select("provider").eq("org_id", c.org.id),
  ]);
  const rs = (rounds.data ?? []) as Round[];
  const roundIds = rs.map((r) => r.id);
  const [slots, results, checks, earlier, ext] = await Promise.all([
    roundIds.length ? L.from("slot").select("id, round_id, application_id, starts_at, ends_at, panel, meet_url, meet_error, status, approved, proposed_by").in("round_id", roundIds).neq("status", "cancelled").order("starts_at") : Promise.resolve({ data: [] }),
    roundIds.length ? L.from("round_result").select("round_id, application_id, result").in("round_id", roundIds) : Promise.resolve({ data: [] }),
    roundIds.length ? L.from("round_checkin").select("round_id").in("round_id", roundIds) : Promise.resolve({ data: [] }),
    c.isStaff && !["completed", "cancelled"].includes(d.status) ? L.from("drive").select("id, title, starts_on").eq("org_id", c.org.id).eq("company_id", d.company_id).neq("id", id).order("starts_on", { ascending: false, nullsFirst: false }).limit(10) : Promise.resolve({ data: [] }),
    c.isStaff && d.public_mode === "open" ? L.from("external_registrant").select("id, full_name, email, phone, college, programme, batch_year, cgpa, status").eq("drive_id", id).order("created_at").limit(1000) : Promise.resolve({ data: [] }),
  ]);
  const can = c.isStaff;
  const feedback = await L.rpc("drive_feedback_get", { p_org: c.org.id, p_drive: id });
  const fb = (feedback.data ?? null) as Feedback;
  const coName = co.data?.name ?? "";
  const applicants = (apps.data ?? []) as App[];
  const live = applicants.filter((a) => a.status === "registered" || a.status === "shortlisted");
  const byApp = new Map(applicants.map((a) => [a.id, a]));
  const slotList = (slots.data ?? []) as Slot[];
  const resCount = new Map<number, Record<string, number>>();
  const resOf = new Map<number, Map<number, string>>();
  for (const r of (results.data ?? []) as { round_id: number; application_id: number; result: string }[]) {
    const m = resCount.get(r.round_id) ?? {}; m[r.result] = (m[r.result] ?? 0) + 1; resCount.set(r.round_id, m);
    const a = resOf.get(r.round_id) ?? new Map<number, string>(); a.set(r.application_id, r.result); resOf.set(r.round_id, a);
  }
  const checkCount = new Map<number, number>();
  for (const r of (checks.data ?? []) as { round_id: number }[]) checkCount.set(r.round_id, (checkCount.get(r.round_id) ?? 0) + 1);
  const connected = new Set(((conn.data ?? []) as { provider: string }[]).map((x) => x.provider));
  const meet = { google: connected.has("google"), teams: connected.has("microsoft") };
  const h = await headers();
  const host = h.get("host") ?? "";
  const publicUrl = `${host.startsWith("localhost") ? "http" : "https"}://${host}/apply/${d.public_code}`;
  const closed = d.status === "completed" || d.status === "cancelled";
  return (
    <div className="space-y-4">
      <PageHeader title={d.title ?? coName} sub={<><Link href={`/office/companies/${d.company_id}`} className="hover:underline">{coName}</Link> · {DRIVE_KIND[d.kind]}{d.starts_on ? ` · ${fmtDate(d.starts_on)}${d.ends_on && d.ends_on !== d.starts_on ? ` to ${fmtDate(d.ends_on)}` : ""}` : ""} · <Status tone={driveTone(d.status)}>{DRIVE_STATUS[d.status]}</Status></>}>
        <Link href="/office/drives" className={btnGhost}>All drives</Link>
        <Link href={`/office/applications?drive=${id}`} className={btnGhost}>Applications</Link>
        {can && (NEXT[d.status] ?? []).map(([s, label]) => (
          <ActionForm key={s} action={setDriveStatus}><input type="hidden" name="id" value={id} /><input type="hidden" name="status" value={s} /><Submit className={s === "registration_open" ? btnPrimary : btnGhost}>{label}</Submit></ActionForm>
        ))}
      </PageHeader>
      {d.status === "cancelled" && <p role="status" className="rounded-md border border-cx-line bg-cx-card px-4 py-2.5 text-[13.5px] text-cx-bad">Cancelled: {d.cancel_reason}</p>}
      <div className="grid gap-4 lg:grid-cols-3">
        <Section title="Registration">
          <dl className="space-y-1.5 text-[13.5px]">
            <div><dt className="inline text-cx-muted">Closes: </dt><dd className="inline">{d.registration_deadline ? istShort(d.registration_deadline) : "Not set"}</dd></div>
            <div><dt className="inline text-cx-muted">Venue: </dt><dd className="inline">{d.venue ?? "Not set"}</dd></div>
            <div><dt className="inline text-cx-muted">Applicants: </dt><dd className="inline">{applicants.length} ({live.length} in the process)</dd></div>
            <div><dt className="inline text-cx-muted">Public page: </dt><dd className="inline">{PUBLIC_MODE[d.public_mode]}</dd></div>
            {d.public_mode !== "off" && <div className="break-all"><a href={publicUrl} className={linkCls} target="_blank" rel="noopener">{publicUrl}</a></div>}
          </dl>
        </Section>
        <Section title="Jobs in this drive" flush right={can && !closed ? <Link href={`/office/jobs?company=${d.company_id}&drive=${id}#add`} className={linkCls}>Add a job</Link> : undefined}>
          {(jobs.data ?? []).length ? (
            <ul className="divide-y divide-cx-line">{(jobs.data as { id: number; title: string; kind: string; status: string; ctc_min: number | null; ctc_max: number | null; stipend: number | null }[]).map((j) => (
              <li key={j.id} className="flex items-center justify-between gap-2 px-5 py-2.5 text-[13.5px]"><span><Link href={`/office/jobs/${j.id}`} className={linkCls}>{j.title}</Link><span className="text-cx-muted"> · {ctcText(j)}</span></span><Status tone={jobTone(j.status)}>{JOB_STATUS[j.status]}</Status></li>))}</ul>
          ) : <Empty>No jobs yet. <Link href={`/office/jobs?company=${d.company_id}&drive=${id}#add`} className={linkCls}>Add one</Link>.</Empty>}
        </Section>
        <Section title="Rounds at a glance" flush>
          {rs.length ? (
            <ul className="divide-y divide-cx-line">{rs.map((r) => {
              const m = resCount.get(r.id) ?? {};
              return <li key={r.id} className="px-5 py-2.5 text-[13.5px]"><a href={`#round-${r.id}`} className={linkCls}>{r.seq}. {r.name}</a>
                <div className="text-[12.5px] text-cx-muted">{r.starts_at ? istShort(r.starts_at) : "Time not set"} · {m.pass ?? 0} cleared, {m.fail ?? 0} not, {m.absent ?? 0} absent{r.status !== "scheduled" ? ` · ${r.status}` : ""}</div></li>;
            })}</ul>
          ) : <Empty>No rounds yet.</Empty>}
        </Section>
      </div>

      {rs.map((r) => {
        const rslots = slotList.filter((z) => z.round_id === r.id);
        const withSlot = new Set(rslots.map((z) => z.application_id));
        return (
          <Section key={r.id} title={`Round ${r.seq}: ${r.name}`} desc={`${ROUND_KIND[r.kind]} · ${ROUND_MODE[r.mode]}${r.starts_at ? ` · ${istShort(r.starts_at)}${r.ends_at ? ` to ${istShort(r.ends_at)}` : ""}` : ""}${r.venue ? ` · ${r.venue}` : ""}${r.elimination ? "" : " · not eliminating"}${r.status !== "scheduled" ? ` · ${r.status}` : ""}`}>
            <div id={`round-${r.id}`} className="space-y-4">
              <div className="flex flex-wrap items-center gap-3 text-[13.5px]">
                {r.mode === "online" && <span>Link: {r.meet_url ? <a href={r.meet_url} className={linkCls} target="_blank" rel="noopener">{MEET_LABEL[r.meet_provider ?? "own"] ?? "Open"}</a> : <span className="text-cx-muted">none yet</span>}{r.meet_error && <span className="text-cx-bad"> · {r.meet_error}</span>}</span>}
                {r.assessment_url && <a href={r.assessment_url} className={linkCls} target="_blank" rel="noopener">Online test</a>}
                {r.mode === "in_person" && <span>Checked in: {checkCount.get(r.id) ?? 0}</span>}
                {can && r.mode === "in_person" && r.status === "scheduled" && <Link href={`/office/drives/${id}/checkin/${r.id}`} className={btnGhost}>Check people in</Link>}
                {can && r.status === "scheduled" && (
                  <>
                    <ActionForm action={advanceRound}><input type="hidden" name="round" value={r.id} /><input type="hidden" name="drive" value={id} /><Submit className={btnGhost} pending="Working">Apply results again</Submit></ActionForm>
                    <ActionForm action={setRoundStatus}><input type="hidden" name="id" value={r.id} /><input type="hidden" name="drive" value={id} /><input type="hidden" name="status" value="done" /><Submit className={btnGhost}>Mark done</Submit></ActionForm>
                    <ActionForm action={setRoundStatus}><input type="hidden" name="id" value={r.id} /><input type="hidden" name="drive" value={id} /><input type="hidden" name="status" value="cancelled" /><Submit className={btnQuiet} pending="Cancelling">Cancel round</Submit></ActionForm>
                  </>
                )}
              </div>
              {can && r.status !== "cancelled" && (
                <details className="rounded-md border border-cx-line px-4 py-3" open={r.status === "scheduled" && live.length > 0 && started(r.starts_at)}>
                  <summary className="cursor-pointer text-[13.5px] font-medium">Results ({resOf.get(r.id)?.size ?? 0} recorded)</summary>
                  <div className="mt-3 space-y-4">
                    {live.length > 0 ? (
                      <ActionForm action={gridResults} className="space-y-3">
                        <input type="hidden" name="round" value={r.id} /><input type="hidden" name="drive" value={id} />
                        {r.elimination && <p className="text-[12.5px] text-cx-muted">Not cleared and absent take the student out.</p>}
                        <ul className="grid gap-x-6 gap-y-1.5 md:grid-cols-2">
                          {live.map((a) => {
                            const was = resOf.get(r.id)?.get(a.id) ?? "";
                            return (
                              <li key={a.id} className="flex items-center gap-2 text-[13.5px]">
                                <span className="min-w-0 flex-1 truncate">{a.roll_number} {a.full_name}<span className="text-cx-muted"> · {a.job}</span></span>
                                <input type="hidden" name={`was_${a.id}`} value={was} />
                                <select name={`res_${a.id}`} defaultValue={was} aria-label={`Result for ${a.full_name}`} className={inputBase + " h-9 w-36"}>
                                  <option value="">No result</option>{Object.entries(RESULT_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                                </select>
                              </li>
                            );
                          })}
                        </ul>
                        <div className="flex flex-wrap gap-2"><FillBlank prefix="res_" value="pass">Blank ones: Cleared</FillBlank><Submit className={btnPrimary} pending="Saving">Save results</Submit></div>
                      </ActionForm>
                    ) : <p className="text-[13px] text-cx-muted">Nobody is still in this drive.</p>}
                    <details><summary className="cursor-pointer text-[13px] text-cx-text-2">From the company&apos;s sheet</summary>
                      <div className="mt-3"><RoundSheet action={roundResults} hidden={{ round: r.id, drive: id }}
                        help="Columns: roll number or email, result (pass, fail, absent, hold), score, remark. On an eliminating round, not cleared and absent take the student out."
                        placeholder={"roll,result,score\n21CS001,pass,78\n21CS002,fail,41"} /></div></details>
                  </div></details>
              )}
              {(rslots.length > 0 || (can && r.status === "scheduled")) && (
                <details className="rounded-md border border-cx-line px-4 py-3" open={rslots.length > 0}><summary className="cursor-pointer text-[13.5px] font-medium">Interview slots ({rslots.length})</summary>
                  <div className="mt-3 space-y-3">
                    {rslots.length > 0 && (
                      <Table head={[{ label: "Student" }, { label: "Time" }, { label: "Link" }, { label: "" }]}>
                        {rslots.map((z) => {
                          const a = byApp.get(z.application_id);
                          return (
                            <tr key={z.id}>
                              <td className={td}>{a ? `${a.roll_number} ${a.full_name}` : `#${z.application_id}`}{z.panel && <div className="text-[12px] text-cx-muted">{z.panel}</div>}{!z.approved && <div className="text-[12px] text-cx-warn">Proposed by the recruiter</div>}</td>
                              <td className={td}>{istShort(z.starts_at)} to {istShort(z.ends_at).split(", ").pop()}</td>
                              <td className={td}>{z.meet_url ? <a href={z.meet_url} className={linkCls} target="_blank" rel="noopener">Open</a> : ""}{z.meet_error && <div className="text-[12px] text-cx-bad">{z.meet_error}</div>}</td>
                              <td className={td}>{can && z.status === "scheduled" && (
                                <div className="flex flex-wrap items-center gap-2">
                                  <ActionForm action={moveSlot} className="flex items-center gap-1.5">
                                    <input type="hidden" name="id" value={z.id} /><input type="hidden" name="round" value={r.id} /><input type="hidden" name="drive" value={id} />
                                    <label className="inline-flex items-center gap-1.5 text-[12.5px] text-cx-muted">New start <input required type="datetime-local" name="start" defaultValue={istValue(z.starts_at)} className={inputBase + " w-44"} aria-label="New start" /></label>
                                    <input type="number" name="minutes" min={5} max={480} defaultValue={Math.round((Date.parse(z.ends_at) - Date.parse(z.starts_at)) / 60000)} className={inputBase + " w-16"} aria-label="Minutes" />
                                    <Submit className={btnGhost} pending="Moving">{z.approved ? "Move" : "Approve"}</Submit>
                                  </ActionForm>
                                  <ActionForm action={cancelSlot}><input type="hidden" name="id" value={z.id} /><input type="hidden" name="round" value={r.id} /><input type="hidden" name="drive" value={id} /><Submit className={btnQuiet} pending="Cancelling">Cancel</Submit></ActionForm>
                                </div>)}</td>
                            </tr>
                          );
                        })}
                      </Table>
                    )}
                    {can && r.status === "scheduled" && live.some((a) => !withSlot.has(a.id)) && (
                      <ActionForm action={makeSlots} className="space-y-3">
                        <input type="hidden" name="round" value={r.id} /><input type="hidden" name="drive" value={id} />
                        <div className="max-h-48 overflow-y-auto rounded-md border border-cx-line p-2 text-[13px]">
                          <label className="flex items-center gap-2 border-b border-cx-line pb-1 font-medium"><SelectAll name="app" /> Select all</label>
                          {live.filter((a) => !withSlot.has(a.id)).map((a) => (
                            <label key={a.id} className="flex items-center gap-2 py-0.5"><input type="checkbox" name="app" value={a.id} /> {a.roll_number} {a.full_name} <span className="text-cx-muted">· {a.job} · {APP_STATUS[a.status]}</span></label>
                          ))}
                        </div>
                        <div className="grid gap-3 sm:grid-cols-4">
                          <div><label className={labelCls}>First slot starts</label><input name="start" type="datetime-local" required defaultValue={istValue(r.starts_at)} className={inputCls} /></div>
                          <div><label className={labelCls}>Minutes each</label><input name="minutes" type="number" min={5} max={480} defaultValue={30} className={inputCls} /></div>
                          <div><label className={labelCls}>Gap (minutes)</label><input name="gap" type="number" min={0} max={240} defaultValue={5} className={inputCls} /></div>
                          <div><label className={labelCls}>Panel</label><input name="panel" maxLength={120} className={inputCls} placeholder="Panel 1" /></div>
                        </div>
                        <Submit className={btnPrimary} pending="Making slots">Give slots one after another</Submit>
                      </ActionForm>
                    )}
                  </div>
                </details>
              )}
              {can && r.status === "scheduled" && (
                <details className="rounded-md border border-cx-line px-4 py-3"><summary className="cursor-pointer text-[13.5px] font-medium">Edit round</summary>
                  <div className="mt-3"><RoundForm action={saveRound} driveId={id} r={r} meet={meet} submit="Save round" /></div></details>
              )}
            </div>
          </Section>
        );
      })}

      {can && !closed && (
        <Section title="Add a round">
          <RoundForm action={saveRound} driveId={id} meet={meet} submit="Add round" />
          {((earlier.data ?? []) as unknown[]).length > 0 && (
            <ActionForm action={copyRounds} className="mt-4 flex flex-wrap items-end gap-3 border-t border-cx-line pt-4">
              <input type="hidden" name="drive" value={id} />
              <div className="min-w-[240px] flex-1"><label className={labelCls}>Or copy the rounds of an earlier {coName} drive</label>
                <select name="from" className={inputCls}>{((earlier.data ?? []) as { id: number; title: string | null; starts_on: string | null }[]).map((x) => <option key={x.id} value={x.id}>{x.title ?? coName}{x.starts_on ? ` (${fmtDate(x.starts_on)})` : ""}</option>)}</select></div>
              <Submit className={btnGhost} pending="Copying">Copy rounds</Submit>
            </ActionForm>
          )}
        </Section>
      )}

      {(ext.data ?? []).length > 0 && (
        <Section title={`Outside candidates (${(ext.data ?? []).length})`} flush>
          <ActionForm action={externalStatus}>
            <input type="hidden" name="drive" value={id} />
            <Table head={[{ label: <SelectAll name="ext" /> }, { label: "Name" }, { label: "College" }, { label: "Contact" }, { label: "CGPA", right: true }, { label: "Status" }]}>
              {(ext.data as Ext[]).map((x) => (
                <tr key={x.id}>
                  <td className={td}><input type="checkbox" name="ext" value={x.id} aria-label={`Select ${x.full_name}`} /></td>
                  <td className={td}>{x.full_name}<div className="text-[12px] text-cx-muted">{[x.programme, x.batch_year].filter(Boolean).join(" ")}</div></td>
                  <td className={td}>{x.college}</td>
                  <td className={td}>{x.email}{x.phone ? <div className="text-[12px] text-cx-muted">{x.phone}</div> : null}</td>
                  <td className={td + " text-right"}>{x.cgpa ?? ""}</td>
                  <td className={td}><Status tone={appTone(x.status)}>{APP_STATUS[x.status] ?? x.status}</Status></td>
                </tr>
              ))}
            </Table>
            <div className="flex items-end gap-3 border-t border-cx-line px-5 py-3">
              <select name="status" className={inputBase}><option value="shortlisted">Shortlisted</option><option value="rejected">Not selected</option><option value="registered">Back to registered</option></select>
              <Submit className={btnPrimary}>Apply to ticked</Submit>
            </div>
          </ActionForm>
        </Section>
      )}

      {can && !closed && (
        <Section title="Drive details"><DriveForm action={saveDrive} d={d as DriveRow} submit="Save" /></Section>
      )}
      {!feedback.error && d.status !== "cancelled" && d.status !== "planned" && <DriveFeedback drive={id} value={fb} save={saveDriveFeedback} editable={can && !fb?.from_company} />}
      {can && !closed && (
        <Section title="Cancel this drive" desc="Cancels every round and slot. Students are told in the app.">
          <ActionForm action={setDriveStatus} className="flex flex-wrap items-end gap-3">
            <input type="hidden" name="id" value={id} /><input type="hidden" name="status" value="cancelled" />
            <div className="min-w-[280px] flex-1"><label className={labelCls}>Reason</label><input name="reason" required minLength={3} maxLength={500} className={inputCls} /></div>
            <Submit className={btnDanger} pending="Cancelling">Cancel drive</Submit>
          </ActionForm>
        </Section>
      )}
    </div>
  );
}
