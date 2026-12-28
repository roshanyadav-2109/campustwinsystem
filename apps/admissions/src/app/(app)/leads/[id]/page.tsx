import Link from "next/link";
import { notFound } from "next/navigation";
import { requireOffice } from "@/lib/context";
import { loose } from "@/lib/loose";
import { programmesOf, sourcesOf, peopleOf } from "@/lib/data";
import { logAccess } from "@/lib/access";
import {
  ACTIVITY_KINDS, ACTIVITY_NAME, COUNSELLOR_STAGES, LOST_NAME, LOST_REASONS, OUTCOMES, OUTCOME_NAME, STAGES, STAGE_NAME, TEMPERATURES,
  phoneText, when, isPast,
} from "@/lib/leads";
import { fmtDate } from "@/lib/format";
import { DIRECTION_NAME, talkTime } from "@/lib/channels";
import { PageHeader, Section, Empty, Facts, inputCls, labelCls, btnPrimary, btnGhost, linkCls } from "@/components/ui";
import { Panel } from "@/components/panel";
import { Interest, Staff } from "@/components/people";
import { ActionMark, Dial, Letter, SourceMark, StageChip } from "@/components/dash/marks";
import { AiButton } from "@/components/ai-parts";
import { aiOf } from "@/lib/ai";
import { ActionForm, Submit } from "@/components/action-form";
import { LeadFields, type LeadValues } from "../lead-fields";
import { assignLeads, logActivity, setStage, takeLead, updateLead } from "../actions";
import { CallBox } from "./call-box";
import { MessageBox } from "./message-box";
import { onPhone } from "@/phone/on-phone";
import { PhoneStudent } from "@/phone/leads/student";
import { TaskForm, TasksBox } from "./tasks-box";
import { JourneysBox } from "./journeys-box";
import { PhoneTools } from "@/components/phone-tools";
import { clickToCall } from "./channel-actions";
import { aiCall, aiSummary, aiWrite } from "./ai-actions";

export const dynamic = "force-dynamic";

type Lead = LeadValues & {
  id: number; lead_no: string; full_name: string; stage: string; score: number; owner_id: string | null; last_contact_at: string | null; attempts: number;
  lost_reason: string | null; lost_to: string | null; consent_at: string | null; consent_channel: string | null; consent_version: number | null; consent_by: string | null;
  duplicate_of: number | null; merged_into: number | null; opted_out_at: string | null; opted_out_by: string | null; utm: Record<string, string> | null; created_at: string; next_follow_up_at: string | null;
};
type Act = { id: number; at: string; by_name: string | null; kind: string; outcome: string | null; note: string | null; next_follow_up_at: string | null; detail: Record<string, unknown> | null; duration_sec: number | null; direction: string | null; recording_url: string | null };
const CONSENT: Record<string, string> = { web_form: "Ticked on the enquiry form", office_verbal: "Said yes to the office", import: "Imported file", webhook: "Sent by another site or a partner", legacy: "Recorded in CampusTwin" };

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  return { title: `Enquiry ${(await params).id}` };
}

export default async function LeadPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireOffice();
  const { id } = await params;
  if (!/^\d{1,18}$/.test(id)) notFound();
  const db = loose(ctx.db);
  const [{ data: l }, { data: acts }, programmes, sources, people, { data: callReady }, ai] = await Promise.all([
    db.from("lead").select("*").eq("org_id", ctx.org.id).eq("id", Number(id)).maybeSingle(),
    db.from("activity").select("id, at, by_name, kind, outcome, note, next_follow_up_at, detail, duration_sec, direction, recording_url").eq("lead_id", Number(id)).order("at", { ascending: false }).limit(200),
    programmesOf(ctx), sourcesOf(ctx), peopleOf(ctx), db.rpc("call_ready", { p_org: ctx.org.id }), aiOf(ctx),
  ]);
  const call = (callReady ?? null) as { provider: string | null; my_line: string | null } | null;
  const lead = l as Lead | null;
  if (!lead) notFound();
  await logAccess(ctx, "view", `lead:${lead.id}`, lead.lead_no);
  const timeline = (acts ?? []) as Act[];
  const names = new Map(people.map((p) => [p.user_id, p.name]));
  const prog = (pid: number | null | undefined) => programmes.find((p) => p.id === pid);
  const counsellors = people.filter((p) => p.roles.includes("counsellor") || p.roles.includes("head"));
  const canWork = ctx.isCounsellor && !lead.merged_into;
  const stages = ctx.isHead ? STAGES : STAGES.filter(([k]) => COUNSELLOR_STAGES.includes(k));
  const has = (f: string) => !!ai?.features.includes(f as never);
  const src = sources.find((x) => x.id === lead.source_id);
  // the road: where the enquiry is now, and the day it reached each step
  const steps = STAGES.filter(([k]) => k !== "lost"), at = steps.findIndex(([k]) => k === lead.stage);
  const reached = new Map<string, string>([["new", lead.created_at]]);
  for (const a of [...timeline].reverse()) if (a.kind === "stage" && a.detail?.to) reached.set(String(a.detail.to), a.at);
  const lastAt = lead.stage === "lost" ? Math.max(0, ...steps.map(([k], i) => (reached.has(k) ? i : 0))) : at;
  const nextLate = isPast(lead.next_follow_up_at);
  const nextStep = lead.stage === "lost" ? null : !lead.last_contact_at ? "Make the first call" : nextLate ? "Call now, the follow-up is late" : lead.next_follow_up_at ? `Follow up ${when(lead.next_follow_up_at)}` : "Plan the next follow-up";
  const calls = timeline.filter((a) => a.kind === "call");
  const consentLabel = lead.consent_channel ? CONSENT[lead.consent_channel] ?? lead.consent_channel : "Not recorded";

  const changes = (
    <>
          <Panel button="Change stage" title="Change stage">
            <ActionForm action={setStage} className="space-y-4">
              <input type="hidden" name="lead" value={lead.id} />
              <div><label htmlFor="stage-s" className={labelCls}>Stage</label><select id="stage-s" name="stage" defaultValue={lead.stage} className={inputCls}>{stages.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></div>
              <div><label htmlFor="lost_reason" className={labelCls}>If lost, why</label>
                <select id="lost_reason" name="lost_reason" defaultValue={lead.lost_reason ?? ""} data-req-if="stage=lost" className={inputCls}><option value="">Choose</option>{LOST_REASONS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></div>
              <div><label htmlFor="lost_to" className={labelCls}>If joined elsewhere, where</label><input id="lost_to" name="lost_to" maxLength={120} defaultValue={lead.lost_to ?? ""} className={inputCls} /></div>
              <Submit className={btnPrimary} pending="Saving">Save</Submit>
            </ActionForm>
          </Panel>
          <Panel button="Edit details" title="Edit details" wide>
            <ActionForm action={updateLead} className="space-y-4">
              <input type="hidden" name="lead" value={lead.id} />
              <LeadFields v={lead} programmes={programmes} sources={sources} />
              <Submit className={btnPrimary} pending="Saving">Save details</Submit>
            </ActionForm>
          </Panel>
        </>
  );
  const takeIt = !ctx.isHead && ctx.isCounsellor && !lead.owner_id && !lead.merged_into && <ActionForm action={takeLead}><input type="hidden" name="lead" value={lead.id} /><Submit className={btnPrimary} pending="Taking">Take this enquiry</Submit></ActionForm>;
  const notes = (
    <>
      {lead.merged_into && <p role="status" className="edge mb-4 rounded-xl px-5 py-3 text-[13.5px]">This enquiry was merged. <Link href={`/leads/${lead.merged_into}`} className={linkCls}>Open the one that was kept</Link></p>}
      {lead.duplicate_of && !lead.merged_into && <p role="status" className="edge mb-4 rounded-xl px-5 py-3 text-[13.5px]">Another enquiry has the same phone or email. <Link href={`/leads/${lead.duplicate_of}`} className={linkCls}>See the other one</Link></p>}
    </>
  );
  const quick = (
    <div className="mt-4 grid grid-cols-4 gap-2 text-center text-[12.5px]">
                <a href={lead.phone ? `tel:+${lead.phone.length === 10 ? "91" + lead.phone : lead.phone}` : undefined} className="flex flex-col items-center gap-1.5 rounded-md py-1.5 hover:bg-cx-hover"><ActionMark kind="call" size={38} />Call</a>
                <a href={lead.phone ? `https://wa.me/${lead.phone.length === 10 ? "91" + lead.phone : lead.phone}` : undefined} target="_blank" rel="noopener noreferrer" className="flex flex-col items-center gap-1.5 rounded-md py-1.5 hover:bg-cx-hover"><ActionMark kind="whatsapp" size={38} />WhatsApp</a>
                <Panel className="flex flex-col items-center gap-1.5 rounded-md py-1.5 hover:bg-cx-hover" title={`Message ${lead.full_name}`} button={<><ActionMark kind="email" size={38} />Message</>}>
                  <MessageBox ctx={ctx} leadId={lead.id} optedOutAt={lead.opted_out_at} optedOutBy={lead.opted_out_by} write={has("ready_reply") ? <AiButton action={aiWrite} lead={lead.id} into="msg-body" quiet>Write for me</AiButton> : undefined} />
                </Panel>
                <Panel className="flex flex-col items-center gap-1.5 rounded-md py-1.5 hover:bg-cx-hover" title="Log a visit, message or note" button={<><ActionMark kind="note" size={38} />Log</>}>
                  <ActionForm action={logActivity} reset className="space-y-4">
                    <input type="hidden" name="lead" value={lead.id} />
                    <div><label htmlFor="kind" className={labelCls}>What<span className="text-cx-bad" aria-hidden="true"> *</span></label>
                      <select id="kind" name="kind" required defaultValue="visit" className={inputCls}>{ACTIVITY_KINDS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></div>
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div><label htmlFor="outcome" className={labelCls}>Call result</label>
                        <select id="outcome" name="outcome" defaultValue="" data-req-if="kind=call" className={inputCls}><option value="">Choose</option>{OUTCOMES.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></div>
                      <div><label htmlFor="temperature-a" className={labelCls}>Interest now</label>
                        <select id="temperature-a" name="temperature" defaultValue="" className={inputCls}><option value="">Unchanged</option>{TEMPERATURES.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></div>
                    </div>
                    <div><label htmlFor="note-a" className={labelCls}>Notes</label><textarea id="note-a" name="note" rows={3} maxLength={1000} data-req-if="kind=note" className={inputCls} /></div>
                    <div><label htmlFor="next-a" className={labelCls}>Next follow-up</label><input id="next-a" name="next_follow_up_at" type="datetime-local" className={inputCls} /></div>
                    <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" name="no_follow_up" className="h-4 w-4 accent-[#1f74dd]" /> Nothing planned</label>
                    <Submit className={btnPrimary} pending="Saving">Save</Submit>
                  </ActionForm>
                </Panel>
              </div>
  );
  const details = (
    <Section title="Details">
            <Facts rows={[
              ["Mobile", lead.phone ? <PhoneTools key="p" phone={lead.phone} label={phoneText(lead.phone)} /> : "None"],
              ...(lead.alt_phone ? [["Second mobile", <PhoneTools key="p2" phone={lead.alt_phone} label={phoneText(lead.alt_phone)} />] as [string, React.ReactNode]] : []),
              ["Email", <span key="e" className="break-all">{lead.email ?? "None"}</span>],
              ["Programme", <span key="g">{prog(lead.programme_id)?.name ?? "Not decided"}{lead.programme2_id && <span className="block font-normal text-cx-text-2">Second choice: {prog(lead.programme2_id)?.name}</span>}</span>],
              ["Source", src ? <span key="s" className="inline-flex items-center gap-2"><SourceMark kind={src.kind} name={src.name} />{src.name}</span> : "Not known"],
              ...(lead.utm && Object.keys(lead.utm).length > 0 ? [["Ad", <span key="u">{Object.values(lead.utm).join(", ")}</span>] as [string, React.ReactNode]] : []),
              ["Consent", <span key="c">{consentLabel}{lead.consent_at && <span className="block font-normal text-cx-text-2">{fmtDate(lead.consent_at.slice(0, 10))}</span>}</span>],
              ...(lead.stage === "lost" ? [["Lost", `${LOST_NAME[lead.lost_reason ?? ""] ?? "Other"}${lead.lost_to ? `, ${lead.lost_to}` : ""}`] as [string, React.ReactNode]] : []),
            ]} />
          </Section>
  );
  const owner = (
    <Section title="Counsellor" right={ctx.isHead && !lead.merged_into ? (
            <Panel button="Change" title="Change counsellor">
              <ActionForm action={assignLeads} className="space-y-4">
                <input type="hidden" name="lead" value={lead.id} />
                <div><label htmlFor="owner-s" className={labelCls}>Counsellor</label><select id="owner-s" name="owner_id" defaultValue={lead.owner_id ?? ""} className={inputCls}>
                  <option value="">Nobody</option>
                  {counsellors.map((c) => <option key={c.user_id} value={c.user_id}>{c.name}</option>)}
                </select></div>
                <Submit className={btnPrimary} pending="Saving">Save</Submit>
              </ActionForm>
            </Panel>) : undefined}>
            <p className="text-[13.5px] font-medium"><Staff name={lead.owner_id ? names.get(lead.owner_id) ?? "Former staff" : null} /></p>
          </Section>
  );
  const callNow = (
    <div className="flex flex-wrap gap-2">
                  {has("ai_calling") && lead.phone && !lead.opted_out_at && <AiButton action={aiCall} lead={lead.id}>AI call</AiButton>}
                  {call?.provider && call.my_line && lead.phone && <ActionForm action={clickToCall}><input type="hidden" name="lead" value={lead.id} /><Submit className={btnGhost} pending="Calling">Call through {call.provider}</Submit></ActionForm>}
                  <Panel button="Log a call" title="Log a call" className={btnPrimary}><CallBox leadId={lead.id} /></Panel>
                </div>
  );
  const activity = (
    <Section title="Activity">
            {timeline.length ? (
              <ol>
                {timeline.map((a, i) => {
                  const what = a.kind === "stage" && a.detail ? `Moved to ${STAGE_NAME[String(a.detail.to)] ?? String(a.detail.to)}${a.detail.lost_reason ? `, ${LOST_NAME[String(a.detail.lost_reason)] ?? ""}` : ""}`
                    : a.kind === "assign" && a.detail ? `Given to ${a.detail.to ? names.get(String(a.detail.to)) ?? "a counsellor" : "nobody"}`
                    : a.kind === "merge" && a.detail ? `${String(a.detail.merged)} joined into this one`
                    : `${ACTIVITY_NAME[a.kind] ?? a.kind}${a.outcome ? `, ${(OUTCOME_NAME[a.outcome] ?? a.outcome).toLowerCase()}` : ""}`;
                  const talk = a.kind === "call" ? [a.direction ? DIRECTION_NAME[a.direction] ?? a.direction : "", a.duration_sec != null ? talkTime(a.duration_sec) : ""].filter(Boolean).join(", ") : "";
                  return (
                    <li key={a.id} className="relative flex gap-3.5 pb-5 last:pb-0">
                      {i < timeline.length - 1 && <span aria-hidden="true" className="absolute bottom-0 left-[16px] top-[38px] w-px bg-cx-line" />}
                      <ActionMark kind={["call", "whatsapp", "email", "visit", "note", "stage", "assign"].includes(a.kind) ? a.kind : "other"} />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-baseline justify-between gap-x-4"><p className="text-[13.5px] font-medium">{what}</p><time className="text-[12.5px] text-cx-muted">{when(a.at)}</time></div>
                        <p className="text-[12.5px] text-cx-muted">{[a.by_name, talk].filter(Boolean).join(", ")}</p>
                        {a.note && <p className="mt-1.5 whitespace-pre-line break-words rounded-md bg-[#f6f7fb] px-3 py-2 text-[13.5px]">{a.note}</p>}
                        {a.kind === "call" && a.recording_url && (
                          <div className="mt-1.5 flex flex-wrap items-center gap-3 text-[13px]"><a href={a.recording_url} target="_blank" rel="noopener noreferrer" className={linkCls}>Play recording</a>
                            {has("call_summary") && canWork && <AiButton action={aiSummary} lead={lead.id} item={a.id} quiet>Sum up this call</AiButton>}</div>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ol>
            ) : <Empty>Nothing yet</Empty>}
          </Section>
  );
  const work = (
    <>
      <TasksBox ctx={ctx} leadId={lead.id} counsellors={counsellors} canWork={canWork} add={canWork ? <Panel button="Add task" title="Add task"><TaskForm leadId={lead.id} counsellors={counsellors} head={ctx.isHead} /></Panel> : undefined} />
          <JourneysBox ctx={ctx} leadId={lead.id} canWork={canWork} />
    </>
  );
  if (await onPhone()) {
    return (
      <PhoneStudent
        name={lead.full_name} no={lead.lead_no} score={lead.score} step={nextStep} late={nextLate} at={lastAt} steps={steps.map(([, n]) => n)}
        chips={<><StageChip stage={lead.stage}>{STAGE_NAME[lead.stage] ?? lead.stage}</StageChip>{lead.temperature && <Interest value={lead.temperature} />}</>}
        notes={notes} quick={canWork && quick} callNow={canWork && callNow} changes={canWork && changes} takeIt={takeIt} activity={activity} work={work} details={details} owner={owner}
      />
    );
  }

  return (
    <div>
      <PageHeader title="Student" back={{ href: "/leads", label: "All enquiries" }}>
        {canWork && changes}
        {takeIt}
      </PageHeader>
      {notes}

      <div className="grid items-start gap-4 lg:grid-cols-[330px_minmax(0,1fr)]">
        <div className="min-w-0 space-y-4">
          <section className="edge rounded-xl bg-white p-5">
            <div className="flex items-center gap-3.5">
              <Letter name={lead.full_name} size={56} />
              <div className="min-w-0"><h2 className="break-words text-[18px] font-semibold leading-6 tracking-[-0.01em]">{lead.full_name}</h2><p className="text-[13px] text-cx-muted">{lead.lead_no}</p></div>
            </div>
            <div className="mt-3.5 flex flex-wrap gap-2"><StageChip stage={lead.stage}>{STAGE_NAME[lead.stage] ?? lead.stage}</StageChip>{lead.temperature && <Interest value={lead.temperature} />}</div>
            {canWork && quick}
          </section>

          {details}

          {owner}
        </div>

        <div className="min-w-0 space-y-4">
          <section aria-label="Journey" className="edge overflow-x-auto rounded-xl bg-white px-3 py-5">
            <ol className="flex min-w-[560px]">
              {steps.map(([k, n], i) => {
                const done = i <= lastAt, last = i === lastAt;
                return (
                  <li key={k} aria-current={last ? "step" : undefined} className="relative flex-1 text-center">
                    {i > 0 && <span aria-hidden="true" className={`absolute right-1/2 top-[13px] mr-[16px] h-[2px] w-[calc(100%-32px)] ${done ? "bg-cx-blue" : "bg-[#dfe3ec]"}`} />}
                    <span className={`relative mx-auto flex h-7 w-7 items-center justify-center rounded-full ${done ? (k === "admitted" ? "bg-[#16a765]" : "bg-cx-blue") + " text-white" : "bg-[#e9ecf3] text-[#8a90a0]"}`}>
                      {done ? <svg width="13" height="13" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="M2.5 6.4l2.4 2.3 4.6-5" /></svg> : <span className="h-2 w-2 rounded-full bg-current" />}
                    </span>
                    <span className={`mt-2 block text-[13px] ${last ? "font-semibold" : done ? "font-medium" : "text-cx-muted"}`}>{n}</span>
                    <span className="block text-[12px] text-cx-muted">{done && reached.has(k) ? fmtDate(reached.get(k)!.slice(0, 10)) : ""}</span>
                  </li>
                );
              })}
            </ol>
          </section>

          <div className="edge grid overflow-hidden rounded-xl bg-white sm:grid-cols-[auto_minmax(0,1fr)]">
            <div className="flex items-center justify-center gap-4 px-6 py-4"><Dial value={lead.score} /><span className="text-[13px]"><span className="block font-semibold">Score</span><span className="text-cx-muted">{calls.length === 1 ? "1 call" : `${calls.length} calls`}{lead.last_contact_at ? `, last ${when(lead.last_contact_at)}` : " so far"}</span></span></div>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-cx-line bg-[#e9f3fe] px-5 py-4 sm:border-t-0">
              <div className="flex min-w-0 items-center gap-3"><ActionMark kind="call" size={36} /><span className="min-w-0"><span className="block text-[12.5px] text-cx-text-2">Next step</span><span className={`block text-[14.5px] font-semibold ${nextLate ? "text-cx-bad" : ""}`}>{nextStep ?? "Closed"}</span></span></div>
              {canWork && callNow}
            </div>
          </div>

          {activity}

          {work}
        </div>
      </div>
    </div>
  );
}
