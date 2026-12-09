import Link from "next/link";
import { notFound } from "next/navigation";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { EMPLOYMENT_TYPES, fmtDate } from "@/lib/format";
import { POST_TYPES, STAFF_CATEGORIES } from "@/lib/people";
import { INTERVIEW_KINDS, INTERVIEW_MODES, REC_LABEL, STAGES, STAGE_LABEL, STAGE_TONE, fmtDateTime } from "@/lib/recruit";
import { loadLookups } from "@/lib/lookups";
import { PageHeader, Section, Empty, Status, inputCls, labelCls, btnPrimary, btnGhost, btnQuiet } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { cancelInterview, decideOffer, hireCandidate, issueOffer, moveApplication, rescheduleInterview, scheduleInterview } from "../../actions";
import { meetConfig } from "@/lib/meeting-config";
import { ResumeUpload } from "./resume-upload";
import { OfferLink } from "./offer-link";
import { EraseCandidate } from "./erase-candidate";
import { RequireWhen } from "@/components/require-when";

export const metadata = { title: "Candidate" };

type Interview = { id: number; kind: string; round_name: string | null; scheduled_at: string; duration_min: number; mode: string; venue: string | null; status: string; meet_provider: string | null; meet_url: string | null; meet_error: string | null };
type Answer = { id: number; label: string; kind: string; answer: string | null; file_key: string | null; flagged: boolean };
type Panel = { interview_id: number; employee_id: number; score: number | null; recommendation: string | null; comments: string | null; submitted_at: string | null };
type Offer = { id: number; number: string; status: string; joining_on: string; issued_on: string; ctc_text: string | null };

export default async function Application({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^\d+$/.test(id)) notFound();
  const ctx = await getCtx();
  const db = loose(ctx.db);
  const { data: hrFlag } = await db.rpc("can_edit_records", { p_org: ctx.org.id });
  const isHr = hrFlag === true;
  const { data: a } = await db.from("application").select("*").eq("org_id", ctx.org.id).eq("id", Number(id)).maybeSingle();
  if (!a) notFound();   // a panel member only ever gets here for their own candidates
  const [{ data: ap }, { data: op }, { data: ivs }] = await Promise.all([
    db.from("applicant").select("*").eq("org_id", ctx.org.id).eq("id", a.applicant_id).maybeSingle(),
    db.from("opening").select("*").eq("org_id", ctx.org.id).eq("id", a.opening_id).maybeSingle(),
    db.from("interview").select("*").eq("application_id", a.id).order("scheduled_at"),
  ]);
  const interviews = (ivs ?? []) as Interview[];
  const { data: panelRows } = interviews.length ? await db.from("interview_panel").select("*").in("interview_id", interviews.map((i) => i.id)) : { data: [] };
  const panel = (panelRows ?? []) as Panel[];

  const { data: ansRows } = await db.from("application_answer").select("id, label, kind, answer, file_key, flagged").eq("application_id", a.id).order("id");
  const answers = (ansRows ?? []) as Answer[];
  let connected: string[] = [];
  if (isHr) {
    const { data: conns } = await db.from("meeting_conn").select("provider").eq("org_id", ctx.org.id);
    connected = ((conns ?? []) as { provider: string }[]).map((c) => c.provider);
  }
  const meetGoogle = connected.includes("google") && meetConfig("google") !== null;
  const meetTeams = connected.includes("microsoft") && meetConfig("microsoft") !== null;
  let lk: Awaited<ReturnType<typeof loadLookups>> | null = null;
  let offers: Offer[] = [];
  let templates: { id: number; name: string }[] = [];
  let onboarding: { id: number; name: string }[] = [];
  let nextCode = "";
  if (isHr) {
    lk = await loadLookups(db, ctx.org.id, true);
    const [{ data: of }, { data: tp }, { data: ob }, { data: codes }] = await Promise.all([
      db.from("offer").select("id, number, status, joining_on, issued_on, ctc_text").eq("application_id", a.id).order("created_at", { ascending: false }),
      db.from("letter_template").select("id, name").eq("org_id", ctx.org.id).eq("kind", "offer").eq("active", true),
      db.from("onboarding_template").select("id, name").eq("org_id", ctx.org.id).eq("active", true),
      db.from("employee").select("code").eq("org_id", ctx.org.id).order("created_at", { ascending: false }).limit(1),
    ]);
    offers = (of ?? []) as Offer[];
    templates = tp ?? [];
    onboarding = ob ?? [];
    const last = (codes?.[0]?.code as string | undefined) ?? "";
    const m = /^(.*?)(\d+)$/.exec(last);
    nextCode = m ? m[1] + String(Number(m[2]) + 1).padStart(m[2].length, "0") : "";
  }
  const who = new Map((lk?.people ?? []).map((p) => [p.id, p.full_name]));
  const liveOffer = offers.find((o) => o.status === "issued" || o.status === "accepted");

  return (
    <div>
      <PageHeader title={ap?.full_name ?? "Candidate"} sub={<>{op?.title} · <Status tone={STAGE_TONE[a.stage] ?? "off"}>{STAGE_LABEL[a.stage]}</Status></>}>
        {isHr && <Link href={`/recruitment/openings/${a.opening_id}`} className={btnGhost}>The opening</Link>}
      </PageHeader>

      <div className="grid items-start gap-4 lg:grid-cols-[1fr_340px]">
        <div className="space-y-4">
          <Section title="Interviews" desc={isHr ? undefined : "Score the interviews you are on from My interviews."}>
            {interviews.length ? (
              <ul className="divide-y divide-cx-line">
                {interviews.map((i) => {
                  const rows = panel.filter((p) => p.interview_id === i.id);
                  return (
                    <li key={i.id} className="py-3 first:pt-0 last:pb-0">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="text-[14px] font-medium text-cx-text">{INTERVIEW_KINDS.find(([k]) => k === i.kind)?.[1]}{i.round_name ? `: ${i.round_name}` : ""}</p>
                          <p className="text-[12.5px] text-cx-muted">{fmtDateTime(i.scheduled_at)} · {i.duration_min} min · {INTERVIEW_MODES.find(([k]) => k === i.mode)?.[1]}{i.venue ? ` · ${i.venue}` : ""}</p>
                          {i.meet_url && <p className="text-[12.5px]"><a href={i.meet_url} target="_blank" rel="noopener noreferrer" className="text-cx-link hover:underline">Join the video meeting ({i.meet_provider === "google" ? "Google Meet" : i.meet_provider === "teams" ? "Microsoft Teams" : "link"})</a></p>}
                          {i.meet_error && <p className="text-[12.5px] text-cx-bad">{i.meet_error}</p>}
                        </div>
                        <div className="flex items-center gap-3">
                          <Status tone={i.status === "done" ? "ok" : i.status === "cancelled" ? "off" : "warn"}>{i.status === "done" ? "Done" : i.status === "cancelled" ? "Cancelled" : "Scheduled"}</Status>
                          {isHr && i.status === "scheduled" && <ActionForm action={cancelInterview}><input type="hidden" name="id" value={i.id} /><Submit className={btnQuiet} pending="Cancelling">Cancel</Submit></ActionForm>}
                        </div>
                        {isHr && i.status === "scheduled" && (
                          <details className="mt-2 w-full text-[13px]">
                            <summary className="cursor-pointer text-cx-link">Move to another time</summary>
                            <ActionForm action={rescheduleInterview} className="mt-2 flex flex-wrap items-end gap-2">
                              <input type="hidden" name="id" value={i.id} />
                              <div><label htmlFor={`rs-w-${i.id}`} className={labelCls}>New date and time (IST)</label><input id={`rs-w-${i.id}`} name="when" type="datetime-local" required className={inputCls} /></div>
                              <div className="w-24"><label htmlFor={`rs-m-${i.id}`} className={labelCls}>Minutes</label><input id={`rs-m-${i.id}`} name="minutes" type="number" min={5} max={600} defaultValue={i.duration_min} className={inputCls} /></div>
                              <Submit className={btnGhost} pending="Moving">Move</Submit>
                            </ActionForm>
                          </details>
                        )}
                      </div>
                      <ul className="mt-2 space-y-1">
                        {rows.map((p) => (
                          <li key={p.employee_id} className="text-[13px] text-cx-text-2">
                            <span className="font-medium text-cx-text">{isHr ? who.get(p.employee_id) ?? "Panel member" : "You"}</span>
                            {p.submitted_at ? <>: {p.score}/10, {REC_LABEL[p.recommendation ?? ""] ?? ""}{p.comments ? `. ${p.comments}` : ""}</> : ": not scored yet"}
                          </li>
                        ))}
                      </ul>
                    </li>
                  );
                })}
              </ul>
            ) : <Empty>No interviews yet.</Empty>}
          </Section>

          {isHr && lk && !["rejected", "withdrawn", "hired"].includes(a.stage) && (
            <Section title="Schedule an interview">
              <ActionForm action={scheduleInterview} reset className="space-y-3">
                <input type="hidden" name="application_id" value={a.id} />
                <div className="grid gap-3 sm:grid-cols-3">
                  <div><label htmlFor="iv-kind" className={labelCls}>Kind</label><select required id="iv-kind" name="kind" className={inputCls}>{INTERVIEW_KINDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
                  <div><label htmlFor="iv-round" className={labelCls}>Round</label><input id="iv-round" name="round" maxLength={80} placeholder="For example, Round 1" className={inputCls} /></div>
                  <div><label htmlFor="iv-when" className={labelCls}>Date and time (IST)</label><input id="iv-when" name="when" type="datetime-local" required className={inputCls} /></div>
                  <div><label htmlFor="iv-min" className={labelCls}>Minutes</label><input id="iv-min" name="minutes" type="number" min={5} max={600} defaultValue={30} className={inputCls} /></div>
                  <div><label htmlFor="iv-mode" className={labelCls}>How</label><select required id="iv-mode" name="mode" className={inputCls}>{INTERVIEW_MODES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
                  <div><label htmlFor="iv-venue" className={labelCls}>Room or note</label><input id="iv-venue" name="venue" maxLength={300} className={inputCls} /></div>
                </div>
                <div className="grid gap-3 sm:grid-cols-3">
                  <div><label htmlFor="iv-meet" className={labelCls}>Video meeting</label>
                    <select id="iv-meet" name="meet" defaultValue="" className={inputCls}>
                      <option value="">No video link</option>
                      {meetGoogle && <option value="google">Google Meet (made for you)</option>}
                      {meetTeams && <option value="teams">Microsoft Teams (made for you)</option>}
                      <option value="own">My own link (Zoom, Jitsi, any)</option>
                    </select></div>
                  <RequireWhen field="meet" values={["own"]} className="sm:col-span-2"><label htmlFor="iv-url" className={labelCls}>Your own link (only for &quot;My own link&quot;)</label><input id="iv-url" name="meet_url" data-req type="url" maxLength={600} placeholder="https://" className={inputCls} /></RequireWhen>
                </div>
                {(meetGoogle || meetTeams) && <label className="flex items-center gap-2 text-[13.5px] text-cx-text"><input type="checkbox" name="invite" className="h-4 w-4 rounded border-cx-line-strong" /> Also send a calendar invitation to the candidate and the panel (Meet and Teams only)</label>}
                <div>
                  <label htmlFor="iv-panel" className={labelCls}>Panel (hold Ctrl or Command to choose several)</label>
                  <select id="iv-panel" name="panel" multiple size={6} required className={inputCls}>
                    {lk.people.map((p) => <option key={p.id} value={p.id}>{p.full_name} ({p.code})</option>)}
                  </select>
                  <p className="mt-1 text-[12.5px] text-cx-muted">Each panel member sees only this candidate, and only their own score.</p>
                </div>
                <Submit className={btnPrimary} pending="Scheduling">Schedule</Submit>
              </ActionForm>
            </Section>
          )}

          {isHr && lk && ["selected", "offered", "hired"].includes(a.stage) && (
            <Section title="Offer and hiring">
              {offers.length > 0 && (
                <ul className="mb-4 divide-y divide-cx-line">
                  {offers.map((o) => (
                    <li key={o.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5 first:pt-0">
                      <div>
                        <p className="text-[14px] font-medium text-cx-text">{o.number} <span className="font-normal text-cx-muted">· joining {fmtDate(o.joining_on)}</span></p>
                        <p className="text-[12.5px] text-cx-muted">{o.status === "issued" ? "Waiting for the candidate" : o.status === "accepted" ? "Accepted" : o.status === "declined" ? "Declined" : "Withdrawn"}</p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Link href={`/print/offer/${o.id}`} className={btnGhost}>Open letter</Link>
                        {o.status === "issued" && (
                          <ActionForm action={decideOffer} className="flex gap-2">
                            <input type="hidden" name="id" value={o.id} />
                            <button name="decision" value="accepted" className={btnPrimary}>Accepted</button>
                            <button name="decision" value="declined" className={btnGhost}>Declined</button>
                            <button name="decision" value="withdrawn" className={btnQuiet}>Withdraw</button>
                          </ActionForm>
                        )}
                        {o.status === "accepted" && a.stage !== "hired" && (
                          <ActionForm action={decideOffer}><input type="hidden" name="id" value={o.id} /><button name="decision" value="withdrawn" className={btnQuiet}>Withdraw</button></ActionForm>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              {liveOffer?.status === "issued" && <div className="mb-4"><OfferLink offerId={liveOffer.id} /></div>}
              {liveOffer?.status === "accepted" && a.stage !== "hired" && (
                <ActionForm action={hireCandidate} className="mb-4 space-y-3 rounded-md border border-cx-line bg-cx-raised p-4">
                  <p className="text-[14px] font-medium text-cx-text">Make them an employee</p>
                  <p className="text-[12.5px] text-cx-muted">Name, email, phone, post, department, location, type and joining date come from the candidate and the offer. Nothing is typed again.</p>
                  <input type="hidden" name="offer_id" value={liveOffer.id} />
                  <div className="grid gap-3 sm:grid-cols-3">
                    <div><label htmlFor="h-code" className={labelCls}>Employee number</label><input id="h-code" name="code" required maxLength={30} defaultValue={nextCode} className={inputCls} /></div>
                    <div><label htmlFor="h-mgr" className={labelCls}>Reports to</label>
                      <select id="h-mgr" name="manager_id" className={inputCls}><option value="">No one yet</option>{lk.people.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}</select></div>
                    <div><label htmlFor="h-ob" className={labelCls}>Onboarding checklist</label>
                      <select id="h-ob" name="onboarding_id" className={inputCls}><option value="">None</option>{onboarding.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></div>
                  </div>
                  <Submit className={btnPrimary} pending="Creating">Hire</Submit>
                </ActionForm>
              )}
              {!liveOffer && a.stage !== "hired" && (
                templates.length ? (
                  <ActionForm action={issueOffer} className="space-y-3">
                    <input type="hidden" name="application_id" value={a.id} />
                    <div className="grid gap-3 sm:grid-cols-3">
                      <div><label htmlFor="o-t" className={labelCls}>Letter</label><select required id="o-t" name="template_id" className={inputCls}>{templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></div>
                      <div><label htmlFor="o-j" className={labelCls}>Joining date</label><input id="o-j" name="joining_on" type="date" required className={inputCls} /></div>
                      <div><label htmlFor="o-v" className={labelCls}>Accept by</label><input id="o-v" name="valid_till" type="date" className={inputCls} /></div>
                      <div><label htmlFor="o-d" className={labelCls}>Designation</label>
                        <select id="o-d" name="designation_id" defaultValue={op?.designation_id ?? ""} className={inputCls}><option value="">As the opening</option>{lk.designations.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></div>
                      <div><label htmlFor="o-dp" className={labelCls}>Department</label>
                        <select id="o-dp" name="department_id" defaultValue={op?.department_id ?? ""} className={inputCls}><option value="">As the opening</option>{lk.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></div>
                      <div><label htmlFor="o-l" className={labelCls}>Location</label>
                        <select id="o-l" name="location_id" defaultValue={op?.location_id ?? ""} className={inputCls}><option value="">As the opening</option>{lk.locations.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></div>
                      <div><label htmlFor="o-e" className={labelCls}>Type</label>
                        <select required id="o-e" name="employment_type" defaultValue={op?.employment_type ?? "permanent"} className={inputCls}>{EMPLOYMENT_TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
                      <div><label htmlFor="o-c" className={labelCls}>Category</label>
                        <select id="o-c" name="staff_category" defaultValue={op?.staff_category ?? ""} className={inputCls}><option value="">Not set</option>{STAFF_CATEGORIES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
                      <div><label htmlFor="o-p" className={labelCls}>Post type</label>
                        <select id="o-p" name="post_type" defaultValue={op?.post_type ?? ""} className={inputCls}><option value="">Not set</option>{POST_TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
                    </div>
                    <div><label htmlFor="o-ctc" className={labelCls}>Compensation, as written in the letter</label><input id="o-ctc" name="ctc" maxLength={200} placeholder="For example, Rs 6.5 lakh a year" className={inputCls} /></div>
                    <Submit className={btnPrimary} pending="Making the letter">Make the offer letter</Submit>
                  </ActionForm>
                ) : <p className="text-[13.5px] text-cx-muted">There is no offer letter template yet. Add the standard templates in Hiring settings.</p>
              )}
            </Section>
          )}
        </div>

        <div className="space-y-4">
          <Section title="Candidate">
            <dl className="space-y-1.5 text-[13.5px]">
              <div><dt className="text-cx-muted">Email</dt><dd className="text-cx-text">{ap?.email}</dd></div>
              {ap?.phone && <div><dt className="text-cx-muted">Phone</dt><dd className="text-cx-text">{ap.phone}</dd></div>}
              {ap?.current_employer && <div><dt className="text-cx-muted">Present employer</dt><dd className="text-cx-text">{ap.current_employer}</dd></div>}
              {ap?.experience_years != null && <div><dt className="text-cx-muted">Experience</dt><dd className="text-cx-text">{ap.experience_years} years</dd></div>}
              {ap?.qualification && <div><dt className="text-cx-muted">Qualification</dt><dd className="text-cx-text">{ap.qualification}</dd></div>}
              {a.source_tag && <div><dt className="text-cx-muted">Came from</dt><dd className="text-cx-text">{a.source_tag}</dd></div>}
              {isHr && a.screen_flag && <div><dt className="text-cx-muted">Flagged by the form&apos;s rules</dt><dd className="text-cx-bad">{a.screen_flag}</dd></div>}
              {a.cover_note && <div><dt className="text-cx-muted">Note from the candidate</dt><dd className="whitespace-pre-line text-cx-text">{a.cover_note}</dd></div>}
              {a.reject_reason && <div><dt className="text-cx-muted">Reason</dt><dd className="text-cx-text">{a.reject_reason}</dd></div>}
              <div><dt className="text-cx-muted">Applied</dt><dd className="text-cx-text">{fmtDate(a.created_at.slice(0, 10))}</dd></div>
              {isHr && a.status_ref && <div><dt className="text-cx-muted">Status reference (the candidate uses it with their email on the status page)</dt><dd className="font-mono text-cx-text">{a.status_ref}</dd></div>}
            </dl>
            <div className="mt-4 border-t border-cx-line pt-4">
              <p className="mb-2 text-[13px] font-medium text-cx-text">Resume</p>
              {a.resume_key ? <Link href={`/recruitment/applications/${a.id}/resume`} target="_blank" className={btnGhost}>Open resume</Link> : <p className="text-[13px] text-cx-muted">No resume.</p>}
              {isHr && <div className="mt-3"><ResumeUpload applicationId={a.id} /></div>}
            </div>
          </Section>

          {answers.length > 0 && (
            <Section title="Answers to the form">
              <dl className="space-y-2 text-[13.5px]">
                {answers.map((w) => (
                  <div key={w.id}>
                    <dt className="text-cx-muted">{w.label}{w.flagged ? " (does not match the rule)" : ""}</dt>
                    <dd className="whitespace-pre-line text-cx-text">{w.file_key ? <Link href={`/recruitment/applications/${a.id}/answer/${w.id}`} target="_blank" className="text-cx-link hover:underline">Open the file</Link> : w.answer}</dd>
                  </div>
                ))}
              </dl>
            </Section>
          )}

          {isHr && (
            <Section title="Stage">
              {a.stage === "hired" ? <p className="text-[13.5px] text-cx-muted">Hired. See the employee record.</p> : a.stage === "offered" ? (
                <p className="text-[13.5px] text-cx-muted">An offer is out. Withdraw it first to change the stage.</p>
              ) : (
                <ActionForm action={moveApplication} className="space-y-3">
                  <input type="hidden" name="id" value={a.id} />
                  <div><label htmlFor="mv-st" className={labelCls}>Move to</label>
                    <select required id="mv-st" name="stage" defaultValue={a.stage} className={inputCls}>
                      {STAGES.filter(([v]) => !["offered", "hired"].includes(v)).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                    </select></div>
                  <div><label htmlFor="mv-why" className={labelCls}>Reason (if rejecting)</label><input id="mv-why" name="reason" maxLength={300} className={inputCls} /></div>
                  <Submit className={btnGhost} pending="Moving">Move</Submit>
                </ActionForm>
              )}
            </Section>
          )}

          {isHr && (
            <Section title="Erase on request" desc="Deletes this person, their applications and resumes for good. An employee made from them is not affected.">
              <EraseCandidate applicantId={a.applicant_id} name={ap?.full_name ?? "this candidate"} />
            </Section>
          )}
        </div>
      </div>
    </div>
  );
}
