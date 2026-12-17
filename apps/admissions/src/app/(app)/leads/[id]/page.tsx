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
import { PageHeader, Section, Empty, inputCls, inputBase, labelCls, btnPrimary, btnGhost, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { LeadFields, type LeadValues } from "../lead-fields";
import { assignLeads, logActivity, setStage, takeLead, updateLead } from "../actions";
import { CallBox } from "./call-box";
import { MessageBox } from "./message-box";
import { TasksBox } from "./tasks-box";
import { JourneysBox } from "./journeys-box";
import { PhoneTools } from "@/components/phone-tools";
import { clickToCall } from "./channel-actions";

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
  const [{ data: l }, { data: acts }, programmes, sources, people, { data: callReady }] = await Promise.all([
    db.from("lead").select("*").eq("org_id", ctx.org.id).eq("id", Number(id)).maybeSingle(),
    db.from("activity").select("id, at, by_name, kind, outcome, note, next_follow_up_at, detail, duration_sec, direction, recording_url").eq("lead_id", Number(id)).order("at", { ascending: false }).limit(200),
    programmesOf(ctx), sourcesOf(ctx), peopleOf(ctx), db.rpc("call_ready", { p_org: ctx.org.id }),
  ]);
  const call = (callReady ?? null) as { provider: string | null; my_line: string | null } | null;
  const lead = l as Lead | null;
  if (!lead) notFound();
  await logAccess(ctx, "view", `lead:${lead.id}`, lead.lead_no);
  const timeline = (acts ?? []) as Act[];
  const names = new Map(people.map((p) => [p.user_id, p.name]));
  const prog = (pid: number | null | undefined) => programmes.find((p) => p.id === pid);
  const counsellors = people.filter((p) => p.roles.includes("counsellor") || p.roles.includes("head"));
  const mine = lead.owner_id === ctx.userId;
  const canWork = ctx.isCounsellor && !lead.merged_into;
  const stages = ctx.isHead ? STAGES : STAGES.filter(([k]) => COUNSELLOR_STAGES.includes(k));
  const consentLabel = lead.consent_channel ? CONSENT[lead.consent_channel] ?? lead.consent_channel : "Not recorded";

  return (
    <div>
      <PageHeader title={lead.full_name} sub={`${lead.lead_no} · ${STAGE_NAME[lead.stage] ?? lead.stage}${lead.temperature ? ` · ${lead.temperature}` : ""} · score ${lead.score}`}>
        <Link href="/leads" className={btnGhost}>All enquiries</Link>
      </PageHeader>
      {lead.merged_into && <p role="status" className="mb-4 rounded-md border border-cx-line bg-cx-card px-4 py-2.5 text-[13.5px] text-cx-text-2">This enquiry was merged. <Link href={`/leads/${lead.merged_into}`} className={linkCls}>Open the one that was kept</Link></p>}
      {lead.duplicate_of && !lead.merged_into && <p role="status" className="mb-4 rounded-md border border-cx-line bg-cx-card px-4 py-2.5 text-[13.5px] text-cx-text-2">Saved on purpose with a phone or email that another enquiry has. <Link href={`/leads/${lead.duplicate_of}`} className={linkCls}>See the other one</Link></p>}

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-4">
          {canWork && (
            <Section title="Log what you did">
              <ActionForm action={logActivity} reset className="space-y-3">
                <input type="hidden" name="lead" value={lead.id} />
                <div className="grid gap-3 sm:grid-cols-3">
                  <div><label htmlFor="kind" className={labelCls}>What<span className="text-cx-bad" aria-hidden="true"> *</span></label>
                    <select id="kind" name="kind" required defaultValue="call" className={inputCls}>{ACTIVITY_KINDS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></div>
                  <div><label htmlFor="outcome" className={labelCls}>Call result</label>
                    <select id="outcome" name="outcome" defaultValue="" data-req-if="kind=call" className={inputCls}><option value="">Choose</option>{OUTCOMES.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></div>
                  <div><label htmlFor="temperature-a" className={labelCls}>Interest now</label>
                    <select id="temperature-a" name="temperature" defaultValue="" className={inputCls}><option value="">Unchanged</option>{TEMPERATURES.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></div>
                </div>
                <div><label htmlFor="note-a" className={labelCls}>Notes</label><textarea id="note-a" name="note" rows={2} maxLength={1000} data-req-if="kind=note" className={inputCls} /></div>
                <div className="flex flex-wrap items-end gap-3">
                  <div><label htmlFor="next-a" className={labelCls}>Next follow-up</label><input id="next-a" name="next_follow_up_at" type="datetime-local" className={inputBase} /></div>
                  <label className="flex items-center gap-2 pb-1.5 text-[13px] text-cx-text-2"><input type="checkbox" name="no_follow_up" className="h-4 w-4 accent-cx-text" /> Nothing planned</label>
                  <Submit className={btnPrimary} pending="Saving">Log it</Submit>
                </div>
                <p className="text-[12.5px] text-cx-muted">Nothing is sent from here: write down the call, message or visit you made.</p>
              </ActionForm>
            </Section>
          )}

          {canWork && <CallBox leadId={lead.id} />}

          <Section title="Timeline" flush>
            {timeline.length ? (
              <ol className="divide-y divide-cx-line">
                {timeline.map((a) => (
                  <li key={a.id} className="px-5 py-3">
                    <p className="text-[13.5px] text-cx-text">
                      <span className="font-medium">{ACTIVITY_NAME[a.kind] ?? a.kind}</span>
                      {a.outcome && <span>: {OUTCOME_NAME[a.outcome] ?? a.outcome}</span>}
                      {a.kind === "call" && (a.direction || a.duration_sec != null) && <span className="text-cx-text-2"> ({[a.direction ? DIRECTION_NAME[a.direction] ?? a.direction : "", a.duration_sec != null ? talkTime(a.duration_sec) : ""].filter(Boolean).join(", ")})</span>}
                      {a.kind === "call" && a.recording_url && <> <a href={a.recording_url} target="_blank" rel="noopener noreferrer" className={linkCls}>Recording</a></>}
                      {a.kind === "stage" && a.detail && <span>: {STAGE_NAME[String(a.detail.from)] ?? String(a.detail.from)} to {STAGE_NAME[String(a.detail.to)] ?? String(a.detail.to)}{a.detail.lost_reason ? ` (${LOST_NAME[String(a.detail.lost_reason)] ?? ""}${a.detail.lost_to ? `, ${String(a.detail.lost_to)}` : ""})` : ""}</span>}
                      {a.kind === "assign" && a.detail && <span>: {a.detail.to ? names.get(String(a.detail.to)) ?? "a counsellor" : "nobody"}{a.detail.auto ? " (round robin)" : ""}</span>}
                      {a.kind === "merge" && a.detail && <span>: {String(a.detail.merged)} merged in</span>}
                    </p>
                    {a.note && <p className="mt-0.5 whitespace-pre-line text-[13.5px] text-cx-text-2">{a.note}</p>}
                    <p className="mt-0.5 text-[12px] text-cx-faint">{when(a.at)}{a.by_name ? ` · ${a.by_name}` : ""}{a.next_follow_up_at ? ` · next ${when(a.next_follow_up_at)}` : ""}</p>
                  </li>
                ))}
              </ol>
            ) : <Empty>Nothing yet.</Empty>}
          </Section>
        </div>

        <div className="space-y-4">
          <Section title="Contact">
            <dl className="space-y-2 text-[13.5px]">
              <div><dt className="text-[12px] text-cx-muted">Mobile</dt><dd className="text-cx-text">{lead.phone ? <PhoneTools phone={lead.phone} label={phoneText(lead.phone)} /> : "None"}{lead.alt_phone && <span className="block text-cx-text-2">Also <PhoneTools phone={lead.alt_phone} label={phoneText(lead.alt_phone)} /></span>}
                {lead.phone && canWork && call?.provider && (
                  call.my_line ? (
                    <ActionForm action={clickToCall} className="mt-1.5"><input type="hidden" name="lead" value={lead.id} /><Submit className={btnGhost} pending="Calling">Call through {call.provider}</Submit></ActionForm>
                  ) : <span className="mt-1 block text-[12px] text-cx-muted">To call through {call.provider}, set your calling line in My devices.</span>
                )}</dd></div>
              <div><dt className="text-[12px] text-cx-muted">Email</dt><dd className="break-all text-cx-text">{lead.email ?? "None"}</dd></div>
              <div><dt className="text-[12px] text-cx-muted">Programme</dt><dd className="text-cx-text">{prog(lead.programme_id)?.name ?? "Not decided"}{lead.programme2_id && <span className="block text-cx-text-2">Second: {prog(lead.programme2_id)?.name}</span>}</dd></div>
              <div><dt className="text-[12px] text-cx-muted">Counsellor</dt><dd className="text-cx-text">{lead.owner_id ? names.get(lead.owner_id) ?? "Former staff" : "Unassigned"}</dd></div>
              <div><dt className="text-[12px] text-cx-muted">Next follow-up</dt><dd className={isPast(lead.next_follow_up_at) ? "text-cx-bad" : "text-cx-text"}>{lead.next_follow_up_at ? when(lead.next_follow_up_at) : "Nothing planned"}</dd></div>
              <div><dt className="text-[12px] text-cx-muted">Calls and messages</dt><dd className="text-cx-text">{lead.attempts} calls{lead.last_contact_at ? `, last contact ${when(lead.last_contact_at)}` : ""}</dd></div>
              {lead.stage === "lost" && <div><dt className="text-[12px] text-cx-muted">Lost</dt><dd className="text-cx-text">{LOST_NAME[lead.lost_reason ?? ""] ?? "Other"}{lead.lost_to ? `: ${lead.lost_to}` : ""}</dd></div>}
              <div><dt className="text-[12px] text-cx-muted">Consent to contact</dt><dd className="text-cx-text">{consentLabel}{lead.consent_at ? `, ${fmtDate(lead.consent_at.slice(0, 10))}` : ""}<span className="block text-[12px] text-cx-muted">{lead.consent_by ?? ""}{lead.consent_version ? ` (wording version ${lead.consent_version})` : ""}</span></dd></div>
              {lead.utm && Object.keys(lead.utm).length > 0 && <div><dt className="text-[12px] text-cx-muted">Which ad brought them</dt><dd className="text-[12.5px] text-cx-text-2">{Object.entries(lead.utm).map(([k, v]) => `${k.replace("utm_", "")}: ${v}`).join(" · ")}</dd></div>}
            </dl>
          </Section>

          {canWork && (
            <Section title="Stage">
              <ActionForm action={setStage} className="space-y-3">
                <input type="hidden" name="lead" value={lead.id} />
                <select name="stage" aria-label="Stage" defaultValue={lead.stage} className={inputCls}>{stages.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select>
                <div><label htmlFor="lost_reason" className={labelCls}>If lost: why</label>
                  <select id="lost_reason" name="lost_reason" defaultValue={lead.lost_reason ?? ""} data-req-if="stage=lost" className={inputCls}><option value="">Choose</option>{LOST_REASONS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></div>
                <div><label htmlFor="lost_to" className={labelCls}>If joined elsewhere: where</label><input id="lost_to" name="lost_to" maxLength={120} defaultValue={lead.lost_to ?? ""} className={inputCls} /></div>
                <Submit className={btnGhost} pending="Saving">Change stage</Submit>
              </ActionForm>
            </Section>
          )}

          {canWork && <MessageBox ctx={ctx} leadId={lead.id} optedOutAt={lead.opted_out_at} optedOutBy={lead.opted_out_by} />}
          <TasksBox ctx={ctx} leadId={lead.id} counsellors={counsellors} canWork={canWork} />
          <JourneysBox ctx={ctx} leadId={lead.id} canWork={canWork} />

          {ctx.isHead && !lead.merged_into && (
            <Section title="Counsellor">
              <ActionForm action={assignLeads} className="flex gap-2">
                <input type="hidden" name="lead" value={lead.id} />
                <select name="owner_id" aria-label="Counsellor" defaultValue={lead.owner_id ?? ""} className={`${inputBase} min-w-0 flex-1`}>
                  <option value="">Unassigned</option>
                  {counsellors.map((c) => <option key={c.user_id} value={c.user_id}>{c.name}</option>)}
                </select>
                <Submit className={btnGhost} pending="Saving">Assign</Submit>
              </ActionForm>
            </Section>
          )}
          {!ctx.isHead && ctx.isCounsellor && !lead.owner_id && !lead.merged_into && (
            <Section title="Unassigned">
              <ActionForm action={takeLead}><input type="hidden" name="lead" value={lead.id} /><Submit className={btnGhost} pending="Taking">Take this enquiry</Submit></ActionForm>
            </Section>
          )}
          {!mine && !ctx.isHead && lead.owner_id && <p className="px-1 text-[12.5px] text-cx-muted">{names.get(lead.owner_id) ?? "Another counsellor"} looks after this enquiry.</p>}
        </div>
      </div>

      {canWork && (
        <details className="mt-4 rounded-[10px] border border-cx-line bg-cx-card">
          <summary className="cursor-pointer px-5 py-3.5 text-[14px] font-medium text-cx-text">Edit details</summary>
          <div className="border-t border-cx-line p-5">
            <ActionForm action={updateLead} className="space-y-4">
              <input type="hidden" name="lead" value={lead.id} />
              <LeadFields v={lead} programmes={programmes} sources={sources} />
              <Submit className={btnPrimary} pending="Saving">Save details</Submit>
            </ActionForm>
          </div>
        </details>
      )}
    </div>
  );
}
