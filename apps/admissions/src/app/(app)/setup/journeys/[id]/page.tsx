import Link from "next/link";
import { notFound } from "next/navigation";
import { requireHead } from "@/lib/context";
import { loose } from "@/lib/loose";
import { sourcesOf, counsellorsOf } from "@/lib/data";
import { STAGE_NAME } from "@/lib/leads";
import { PageHeader, Section, Empty, Status, inputCls, labelCls, btnPrimary, btnGhost, btnQuiet } from "@/components/ui";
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
      <div><label className={labelCls}>Step *</label><select name="kind" defaultValue={s?.kind ?? "send"} className={inputCls}>{STEP_KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
      {!s && <div><label className={labelCls}>Put it at step number (blank: at the end)</label><input name="pos" type="number" min={1} max={50} className={inputCls} /></div>}
      <div><label className={labelCls}>Message (for Send message)</label>
        <select name="template_id" defaultValue={s?.template_id ?? ""} className={inputCls}><option value="">Choose</option>{templates.map((t) => <option key={t.id} value={t.id}>{t.name} ({t.channel})</option>)}</select></div>
      <div className="grid grid-cols-2 gap-2">
        <div><label className={labelCls}>Wait</label><input name="wait_amount" type="number" min={1} defaultValue={s?.wait_hours ? (days ? s.wait_hours / 24 : s.wait_hours) : ""} className={inputCls} /></div>
        <div><label className={labelCls}>&nbsp;</label><select name="wait_unit" defaultValue={days ? "days" : "hours"} className={inputCls}><option value="hours">hours</option><option value="days">days</option></select></div>
      </div>
      <div><label className={labelCls}>or wait until (date)</label><input name="wait_until" type="date" defaultValue={s?.wait_until ?? ""} className={inputCls} /></div>
      <div><label className={labelCls}>Task (for Give a task)</label><input name="task_title" maxLength={200} defaultValue={s?.task_title ?? ""} placeholder="Call and invite to the open day" className={inputCls} /></div>
      <div><label className={labelCls}>Stage (for Move to stage)</label><select name="stage" defaultValue={s?.stage ?? ""} className={inputCls}><option value="">Choose</option>{STEP_STAGES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
      <div><label className={labelCls}>Counsellor (for Give to a counsellor)</label><select name="owner_id" defaultValue={s?.owner_id ?? ""} className={inputCls}><option value="">Choose</option>{people.map((p) => <option key={p.user_id} value={p.user_id}>{p.name}</option>)}</select></div>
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
    if (s.kind === "task") return `Give the counsellor a task: ${s.task_title}`;
    if (s.kind === "stage") return `Move to ${STAGE_NAME[s.stage ?? ""] ?? s.stage}`;
    if (s.kind === "owner") return `Give to ${pp.find((p) => p.user_id === s.owner_id)?.name ?? "a counsellor"}`;
    if (s.kind === "branch") return `If ${CHECK_NAME[s.cond?.field ?? ""] ?? "?"}${s.cond?.value ? ` ${s.cond.value}` : ""}: go to step ${s.then_pos ?? s.pos + 1}, else step ${s.else_pos ?? s.pos + 1}`;
    return "Stop";
  };
  return (
    <div className="max-w-[1000px] space-y-4">
      <PageHeader title={j.name} sub={`Starts when: ${TRIGGER_NAME[j.trigger] ?? j.trigger}${j.stage ? ` (${STAGE_NAME[j.stage] ?? j.stage})` : ""}`}>
        <Status tone={j.status === "active" ? "ok" : "off"}>{j.status === "active" ? "On" : "Paused"}</Status>
        <ActionForm action={setJourneyStatus}><input type="hidden" name="journey" value={j.id} /><input type="hidden" name="on" value={j.status === "active" ? "0" : "1"} />
          <Submit className={j.status === "active" ? btnGhost : btnPrimary} pending="Saving">{j.status === "active" ? "Pause" : "Switch on"}</Submit></ActionForm>
        <Link href="/setup/journeys" className={btnGhost}>All follow-ups</Link>
      </PageHeader>
      <Section title="Steps" desc="Run in order. Before every step the stop rules are checked." flush>
        {steps.length ? (
          <ol className="divide-y divide-cx-line">
            {steps.map((s) => {
              const x = stat.get(s.id);
              return (
                <li key={s.id} className="px-5 py-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-[13.5px] text-cx-text"><span className="mr-2 tabular-nums text-cx-muted">{s.pos}.</span><span className="font-medium">{STEP_NAME[s.kind]}</span> · {describe(s)}</p>
                      {x && <p className="mt-0.5 text-[12.5px] text-cx-muted">Reached {x.reached}{s.kind === "send" ? ` · sent ${x.sent} · delivered ${x.delivered}` : ""} · went on to apply {x.applied}</p>}
                    </div>
                    <div className="flex items-center gap-3">
                      {(["up", "down", "delete"] as const).map((op) => (
                        <ActionForm key={op} action={stepOp}><input type="hidden" name="step" value={s.id} /><input type="hidden" name="journey" value={j.id} /><input type="hidden" name="op" value={op} />
                          <Submit className={btnQuiet} pending="...">{op === "up" ? "Up" : op === "down" ? "Down" : "Remove"}</Submit></ActionForm>
                      ))}
                    </div>
                  </div>
                  <details className="mt-2"><summary className="cursor-pointer text-[13px] text-cx-link">Change</summary>
                    <ActionForm action={saveStep} className="mt-3 space-y-3"><StepFields s={s} journey={j.id} templates={templates} people={pp} /><Submit className={btnPrimary}>Save step</Submit></ActionForm>
                  </details>
                </li>
              );
            })}
          </ol>
        ) : <Empty>No steps yet.</Empty>}
      </Section>
      <Section title="Add a step">
        <ActionForm action={saveStep} reset className="space-y-3"><StepFields journey={j.id} templates={templates} people={pp} /><Submit className={btnPrimary} pending="Adding">Add step</Submit></ActionForm>
      </Section>
      <Section title="Settings">
        <ActionForm action={saveJourney} className="space-y-3"><JourneyFields j={j} sources={sources.map((s) => ({ id: s.id, name: s.name }))} /><Submit className={btnPrimary}>Save</Submit></ActionForm>
      </Section>
    </div>
  );
}
