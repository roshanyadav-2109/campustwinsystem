import { PickField } from "@/components/picker";
import { peopleOptions } from "@/lib/options";
import { PhoneSteps } from "@/phone/setup/journey";
import { onPhone } from "@/phone/on-phone";
import { notFound } from "next/navigation";
import { requireHead } from "@/lib/context";
import { loose } from "@/lib/loose";
import { sourcesOf, counsellorsOf } from "@/lib/data";
import { STAGE_NAME } from "@/lib/leads";
import { PageHeader, Section, Empty, Status, inputCls, labelCls, btnPrimary, btnGhost, btnDanger } from "@/components/ui";
import { Panel } from "@/components/panel";
import { ActionForm, Submit } from "@/components/action-form";
import { saveJourney, saveStep, stepOp, setJourneyStatus } from "../actions";
import { JourneyFields, type Journey } from "../journey-fields";
import { CHECKS, CHECK_NAME, STEP_KINDS, STEP_NAME, TRIGGER_NAME } from "../words";

export const dynamic = "force-dynamic";
export const metadata = { title: "Automatic follow-up" };

type Step = { id: number; pos: number; kind: string; template_id: number | null; wait_hours: number | null; wait_until: string | null; task_title: string | null; stage: string | null;
  owner_id: string | null; cond: { field?: string; value?: string } | null; then_pos: number | null; else_pos: number | null };
type Stat = { step_id: number; reached: number; sent: number; delivered: number; applied: number };
type T = { id: number; name: string; channel: string };
const STEP_STAGES: [string, string][] = [["contacted", "Contacted"], ["interested", "Interested"], ["visit_booked", "Visit booked"], ["visited", "Visited"], ["lost", "Lost"]];

function StepFields({ s, journey, templates, people }: { s?: Step; journey: number; templates: T[]; people: { user_id: string; name: string }[] }) {
  const days = s?.wait_hours && s.wait_hours % 24 === 0;
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      <input type="hidden" name="journey" value={journey} />
      {s && <input type="hidden" name="id" value={s.id} />}
      <div><label className={labelCls}>Step<span className="text-cx-bad" aria-hidden="true"> *</span></label><select name="kind" defaultValue={s?.kind ?? "send"} className={inputCls}>{STEP_KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
      {!s && <div><label className={labelCls}>At step number (blank: at the end)</label><input name="pos" type="number" min={1} max={50} className={inputCls} /></div>}
      <div><label className={labelCls}>Message (for Send message)</label>
        <select name="template_id" defaultValue={s?.template_id ?? ""} className={inputCls}><option value="">Choose</option>{templates.map((t) => <option key={t.id} value={t.id}>{t.name} ({t.channel})</option>)}</select></div>
      <div className="grid grid-cols-2 gap-2">
        <div><label className={labelCls}>Wait</label><input name="wait_amount" type="number" min={1} defaultValue={s?.wait_hours ? (days ? s.wait_hours / 24 : s.wait_hours) : ""} className={inputCls} /></div>
        <div><label className={labelCls}>&nbsp;</label><select name="wait_unit" defaultValue={days ? "days" : "hours"} className={inputCls}><option value="hours">hours</option><option value="days">days</option></select></div>
      </div>
      <div><label className={labelCls}>or wait until (date)</label><input name="wait_until" type="date" defaultValue={s?.wait_until ?? ""} className={inputCls} /></div>
      <div><label className={labelCls}>Task (for Give a task)</label><input name="task_title" maxLength={200} defaultValue={s?.task_title ?? ""} placeholder="Call and invite to the open day" className={inputCls} /></div>
      <div><label className={labelCls}>Stage (for Move to stage)</label><select name="stage" defaultValue={s?.stage ?? ""} className={inputCls}><option value="">Choose</option>{STEP_STAGES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
      <div><label className={labelCls}>Counsellor (for Give to a counsellor)</label><PickField id="pick-owner_id" name="owner_id" defaultValue={String(s?.owner_id ?? "")} className={inputCls} options={[["", "Choose", { icon: "team" }], ...peopleOptions(people)]} /></div>
      <div><label className={labelCls}>If ... (for If ... then ...)</label><select name="cond_field" defaultValue={s?.cond?.field ?? ""} className={inputCls}><option value="">Choose</option>{CHECKS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
      <div><label className={labelCls}>Value (stage, hot / warm / cold, city)</label><input name="cond_value" defaultValue={s?.cond?.value ?? ""} className={inputCls} /></div>
      <div className="grid grid-cols-2 gap-2">
        <div><label className={labelCls}>Yes: go to step</label><input name="then_pos" type="number" min={1} max={51} defaultValue={s?.then_pos ?? ""} placeholder="next" className={inputCls} /></div>
        <div><label className={labelCls}>No: go to step</label><input name="else_pos" type="number" min={1} max={51} defaultValue={s?.else_pos ?? ""} placeholder="next" className={inputCls} /></div>
      </div>
    </div>
  );
}

export default async function JourneyPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireHead();
  const { id } = await params;
  if (!/^\d{1,18}$/.test(id)) notFound();
  const db = loose(ctx.db);
  const { data } = await db.from("journey").select("id, name, trigger, stage, source_id, utm_campaign, stop_on, day_cap, office_hours, status").eq("org_id", ctx.org.id).eq("id", Number(id)).maybeSingle();
  const j = data as Journey | null;
  if (!j) notFound();
  const [{ data: st }, { data: stats }, { data: tp }, sources, people] = await Promise.all([
    db.from("journey_step").select("id, pos, kind, template_id, wait_hours, wait_until, task_title, stage, owner_id, cond, then_pos, else_pos").eq("journey_id", j.id).order("pos"),
    db.rpc("journey_stats", { p_org: ctx.org.id, p_journey: j.id }),
    db.from("template").select("id, name, channel").eq("org_id", ctx.org.id).eq("is_active", true).order("name"),
    sourcesOf(ctx), counsellorsOf(ctx),
  ]);
  const steps = (st ?? []) as Step[];
  const stat = new Map(((stats ?? []) as Stat[]).map((x) => [x.step_id, x]));
  const templates = (tp ?? []) as T[];
  const pp = people.map((p) => ({ user_id: p.user_id, name: p.name }));
  const describe = (s: Step) => {
    if (s.kind === "send") return `Send "${templates.find((t) => t.id === s.template_id)?.name ?? "a message"}"`;
    if (s.kind === "wait") return s.wait_until ? `Wait until ${s.wait_until}` : `Wait ${s.wait_hours && s.wait_hours % 24 === 0 ? `${s.wait_hours / 24} day(s)` : `${s.wait_hours} hour(s)`}`;
    if (s.kind === "task") return `Task for the counsellor: ${s.task_title}`;
    if (s.kind === "stage") return `Move to ${STAGE_NAME[s.stage ?? ""] ?? s.stage}`;
    if (s.kind === "owner") return `Give to ${pp.find((p) => p.user_id === s.owner_id)?.name ?? "a counsellor"}`;
    if (s.kind === "branch") return `If ${CHECK_NAME[s.cond?.field ?? ""] ?? "?"}${s.cond?.value ? ` ${s.cond.value}` : ""}: go to step ${s.then_pos ?? s.pos + 1}, else step ${s.else_pos ?? s.pos + 1}`;
    return "Stop";
  };
  const on = j.status === "active";
  const phone = await onPhone();
  const startsWhen = `Starts when: ${TRIGGER_NAME[j.trigger] ?? j.trigger}${j.stage ? ` (${STAGE_NAME[j.stage] ?? j.stage})` : ""}`;
  const sheet = (s: Step) => (
    <>
                    <ActionForm action={saveStep} className="space-y-4"><StepFields s={s} journey={j.id} templates={templates} people={pp} /><Submit className={btnPrimary}>Save step</Submit></ActionForm>
                    <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-cx-line pt-4">
                      {(["up", "down", "delete"] as const).map((op) => (
                        <ActionForm key={op} action={stepOp}><input type="hidden" name="step" value={s.id} /><input type="hidden" name="journey" value={j.id} /><input type="hidden" name="op" value={op} />
                          <Submit className={op === "delete" ? btnDanger : btnGhost} pending="...">{op === "up" ? "Move up" : op === "down" ? "Move down" : "Remove step"}</Submit></ActionForm>
                      ))}
                    </div>
    </>
  );
  return (
    <div>
      <PageHeader title={j.name} back={{ href: "/setup/journeys", label: "All follow-ups" }}>
        <Status tone={on ? "ok" : "off"}>{on ? "On" : "Paused"}</Status>
        <ActionForm action={setJourneyStatus}><input type="hidden" name="journey" value={j.id} /><input type="hidden" name="on" value={on ? "0" : "1"} />
          <Submit className={on ? btnGhost : btnPrimary} pending="Saving">{on ? "Pause" : "Switch on"}</Submit></ActionForm>
        <Panel button="Settings" title="Settings">
          <ActionForm action={saveJourney} className="space-y-4"><JourneyFields j={j} sources={sources.map((s) => ({ id: s.id, name: s.name, kind: s.kind }))} /><Submit className={btnPrimary}>Save</Submit></ActionForm>
        </Panel>
        <Panel button="Add step" title="Add step" wide className={on ? btnPrimary : btnGhost}>
          <ActionForm action={saveStep} reset className="space-y-4"><StepFields journey={j.id} templates={templates} people={pp} /><Submit className={btnPrimary} pending="Adding">Add step</Submit></ActionForm>
        </Panel>
      </PageHeader>
      {phone && steps.length ? <PhoneSteps title={startsWhen} rows={steps.map((s) => ({ id: s.id, pos: s.pos, text: describe(s), reached: stat.get(s.id)?.reached, sheet: sheet(s) }))} /> : (
      <Section title={startsWhen} flush>
        {steps.length ? (
          <ol className="divide-y divide-cx-line">
            {steps.map((s) => {
              const x = stat.get(s.id);
              return (
                <li key={s.id} className="flex items-start gap-3.5 px-5 py-3.5">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#e4eafe] text-[13px] font-semibold tabular-nums text-[#2b4fd8]">{s.pos}</span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[13.5px] font-medium">{describe(s)}</p>
                    {x && (
                      <p className="mt-0.5 flex flex-wrap gap-x-5 text-[12.5px] text-cx-muted">
                        <span>Reached <b className="font-semibold text-cx-text">{x.reached}</b></span>
                        {s.kind === "send" && <><span>Sent <b className="font-semibold text-cx-text">{x.sent}</b></span><span>Delivered <b className="font-semibold text-cx-text">{x.delivered}</b></span></>}
                        <span>Applied later <b className="font-semibold text-cx-text">{x.applied}</b></span>
                      </p>
                    )}
                  </div>
                  <Panel button="Change" title={`Step ${s.pos}`} label={`Change step ${s.pos}`} wide>{sheet(s)}                  </Panel>
                </li>
              );
            })}
          </ol>
        ) : <Empty>No steps yet</Empty>}
      </Section>
      )}
    </div>
  );
}
