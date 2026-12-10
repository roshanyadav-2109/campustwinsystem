import { requireConfig } from "@/lib/context";
import { loose } from "@/lib/loose";
import { PRIORITY_LABEL, PAUSE_STATUSES, minutesText } from "@/lib/sla";
import { Section, Empty, inputCls, labelCls, btnPrimary, btnGhost, btnQuiet } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { SlaTabs } from "@/components/sla-tabs";
import { savePolicy, deletePolicy, addRule, toggleRule, deleteRule, installDefaults } from "./actions";

export const metadata = { title: "Service levels" };
export const dynamic = "force-dynamic";

type Policy = { id: number; name: string; position: number; match_priority: string | null; match_type_id: number | null; match_team_id: number | null; respond_minutes: number; resolve_minutes: number; business_hours_id: number | null; pause_on: string[]; active: boolean };
type Rule = { id: number; policy_id: number; level: number; clock: string; trigger: string; pct: number | null; to_kind: string; to_user: string | null; to_team: number | null; to_role: string | null; action: string; active: boolean };
type Opt = { id: number; name: string };

const hrs = (m: number) => String(Math.round((m / 60) * 100) / 100);
const ROLE_TXT: Record<string, string> = { desk_admin: "desk admins", team_lead: "team leads", agent: "agents" };

export default async function Sla() {
  const { db, org } = await requireConfig();
  const l = loose(db);
  const [pol, rul, hours, types, teams, agents] = await Promise.all([
    l.from("sla_policy").select("*").eq("org_id", org.id).order("position").order("id"),
    l.from("escalation_rule").select("*").eq("org_id", org.id).order("level").order("id"),
    l.from("business_hours").select("id, name").eq("org_id", org.id).order("name"),
    l.from("ticket_type").select("id, name").eq("org_id", org.id).eq("active", true).order("name"),
    l.from("team_unit").select("id, name").eq("org_id", org.id).eq("active", true).order("name"),
    l.rpc("agents", { p_org: org.id }),
  ]);
  const policies = (pol.data ?? []) as Policy[], rules = (rul.data ?? []) as Rule[];
  const H = (hours.data ?? []) as Opt[], T = (types.data ?? []) as Opt[], Tm = (teams.data ?? []) as Opt[];
  const A = (agents.data ?? []) as { user_id: string; email: string }[];
  const name = (list: Opt[], id: number | null, none: string) => (id === null ? none : list.find((x) => x.id === id)?.name ?? none);
  const who = (r: Rule) => r.to_kind === "team_lead" ? "the team lead" : r.to_kind === "role" ? ROLE_TXT[r.to_role ?? ""] ?? r.to_role : r.to_kind === "team" ? `team ${name(Tm, r.to_team, "?")}` : A.find((a) => a.user_id === r.to_user)?.email ?? "a person";
  const act = (r: Rule) => (r.action === "notify" ? "Tell" : r.action === "raise_priority" ? "Raise the priority and tell" : "Hand over to");

  return (
    <div>
      <SlaTabs />
      <p className="mb-4 max-w-3xl text-[13.5px] text-cx-text-2">
        A policy sets how long a request may wait for a first reply and for resolution. The first policy (lowest position number) that matches the request&apos;s priority, type and team applies.
        With a working-hours calendar the clock counts only working time; while a request waits for the requester or is on hold the clock stops.
        Requests that match no policy use the hours under Help page settings. Deadlines are checked every 5 minutes.
      </p>
      {!policies.length && (
        <Section title="Start from your current deadlines">
          <p className="mb-3 text-[13.5px] text-cx-text-2">Creates office hours (Monday to Saturday) and one policy for each priority from the deadlines already set on the Help page tab.</p>
          <ActionForm action={installDefaults}><Submit className={btnPrimary}>Add starter policies</Submit></ActionForm>
        </Section>
      )}
      <div className="space-y-4">
        {policies.map((p) => (
          <Section key={p.id} title={p.name} desc={`First reply ${minutesText(p.respond_minutes)}, resolve ${minutesText(p.resolve_minutes)}${p.business_hours_id ? ", working time" : ", round the clock"}${p.active ? "" : " (off)"}`}>
            <PolicyForm p={p} H={H} T={T} Tm={Tm} />
            <div className="mt-2"><DeleteBtn id={p.id} /></div>
            <div className="mt-5 border-t border-cx-line pt-4">
              <h3 className="mb-2 text-[14px] font-semibold text-cx-text">Escalation</h3>
              {rules.filter((r) => r.policy_id === p.id).length ? (
                <ul className="mb-3 divide-y divide-cx-line rounded-md border border-cx-line">
                  {rules.filter((r) => r.policy_id === p.id).map((r) => (
                    <li key={r.id} className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-[13.5px] ${r.active ? "text-cx-text" : "text-cx-faint"}`}>
                      <span>
                        Level {r.level}: {r.trigger === "breached" ? `when the ${r.clock === "respond" ? "first reply" : "resolution"} is late` : `at ${r.pct}% of the ${r.clock === "respond" ? "first-reply" : "resolution"} time`}. {act(r)} {who(r)}.
                      </span>
                      <span className="flex gap-3">
                        <ActionForm action={toggleRule}><input type="hidden" name="id" value={r.id} /><input type="hidden" name="active" value={r.active ? "0" : "1"} /><Submit className={btnQuiet}>{r.active ? "Turn off" : "Turn on"}</Submit></ActionForm>
                        <ActionForm action={deleteRule}><input type="hidden" name="id" value={r.id} /><Submit className={btnQuiet}>Remove</Submit></ActionForm>
                      </span>
                    </li>
                  ))}
                </ul>
              ) : <p className="mb-3 text-[13.5px] text-cx-muted">No escalation yet.</p>}
              <ActionForm action={addRule} reset className="grid gap-2 sm:grid-cols-2 lg:grid-cols-6">
                <input type="hidden" name="policy_id" value={p.id} />
                <div><label className={labelCls} htmlFor={`lv${p.id}`}>Level</label><input id={`lv${p.id}`} name="level" type="number" min={1} max={5} defaultValue={1} className={inputCls} /></div>
                <div><label className={labelCls} htmlFor={`ck${p.id}`}>Clock</label><select id={`ck${p.id}`} name="clock" className={inputCls}><option value="resolve">Resolution</option><option value="respond">First reply</option></select></div>
                <div><label className={labelCls} htmlFor={`tg${p.id}`}>When</label><select id={`tg${p.id}`} name="trigger" className={inputCls}><option value="pct_elapsed">Percent of time used</option><option value="breached">Deadline missed</option></select></div>
                <div><label className={labelCls} htmlFor={`pc${p.id}`}>Percent</label><input id={`pc${p.id}`} name="pct" data-req-if="trigger=pct_elapsed" type="number" min={1} max={200} placeholder="75" className={inputCls} /></div>
                <div><label className={labelCls} htmlFor={`ac${p.id}`}>Do</label><select id={`ac${p.id}`} name="action" className={inputCls}><option value="notify">Tell</option><option value="raise_priority">Raise priority and tell</option><option value="reassign">Hand over to</option></select></div>
                <div><label className={labelCls} htmlFor={`to${p.id}`}>Who</label>
                  <select id={`to${p.id}`} name="to" className={inputCls} defaultValue="team_lead">
                    <option value="team_lead">The team lead</option>
                    <option value="role:desk_admin">All desk admins</option><option value="role:team_lead">All team leads</option>
                    {Tm.map((t) => <option key={t.id} value={`team:${t.id}`}>Team: {t.name}</option>)}
                    {A.map((a) => <option key={a.user_id} value={`user:${a.user_id}`}>{a.email}</option>)}
                  </select></div>
                <div className="sm:col-span-2 lg:col-span-6"><Submit className={btnGhost}>Add escalation</Submit></div>
              </ActionForm>
            </div>
          </Section>
        ))}
        <Section title="New policy">
          <PolicyForm H={H} T={T} Tm={Tm} />
        </Section>
        {!policies.length && <Empty>No policies yet. Requests use the deadlines on the Help page tab.</Empty>}
      </div>
    </div>
  );
}

function PolicyForm({ p, H, T, Tm }: { p?: Policy; H: Opt[]; T: Opt[]; Tm: Opt[] }) {
  const k = p?.id ?? "new";
  return (
    <ActionForm action={savePolicy} reset={!p} className="space-y-3">
      {p && <input type="hidden" name="id" value={p.id} />}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="lg:col-span-2"><label className={labelCls} htmlFor={`n${k}`}>Name</label><input id={`n${k}`} name="name" required maxLength={80} defaultValue={p?.name ?? ""} className={inputCls} /></div>
        <div><label className={labelCls} htmlFor={`rs${k}`}>First reply within (hours)</label><input id={`rs${k}`} name="respond_hours" required type="number" step="0.25" min="0.02" defaultValue={p ? hrs(p.respond_minutes) : ""} className={inputCls} /></div>
        <div><label className={labelCls} htmlFor={`rv${k}`}>Resolve within (hours)</label><input id={`rv${k}`} name="resolve_hours" required type="number" step="0.25" min="0.02" defaultValue={p ? hrs(p.resolve_minutes) : ""} className={inputCls} /></div>
        <div><label className={labelCls} htmlFor={`pr${k}`}>Priority</label>
          <select id={`pr${k}`} name="match_priority" defaultValue={p?.match_priority ?? ""} className={inputCls}><option value="">Any</option>{Object.entries(PRIORITY_LABEL).map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></div>
        <div><label className={labelCls} htmlFor={`ty${k}`}>Request type</label>
          <select id={`ty${k}`} name="match_type_id" defaultValue={p?.match_type_id ?? ""} className={inputCls}><option value="">Any</option>{T.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></div>
        <div><label className={labelCls} htmlFor={`tm${k}`}>Team</label>
          <select id={`tm${k}`} name="match_team_id" defaultValue={p?.match_team_id ?? ""} className={inputCls}><option value="">Any</option>{Tm.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></div>
        <div><label className={labelCls} htmlFor={`bh${k}`}>Counts time</label>
          <select id={`bh${k}`} name="business_hours_id" defaultValue={p?.business_hours_id ?? ""} className={inputCls}><option value="">Round the clock</option>{H.map((t) => <option key={t.id} value={t.id}>Working hours: {t.name}</option>)}</select></div>
        <div><label className={labelCls} htmlFor={`po${k}`}>Position (lower goes first)</label><input id={`po${k}`} name="position" type="number" min={1} max={9999} defaultValue={p?.position ?? 100} className={inputCls} /></div>
        <div className="sm:col-span-2 lg:col-span-3">
          <p className={labelCls}>Stop the clock while a request is</p>
          <div className="flex flex-wrap gap-4 pt-1.5">
            {PAUSE_STATUSES.map(([v, t]) => (
              <label key={v} className="flex items-center gap-2 text-[13.5px] text-cx-text-2"><input type="checkbox" name="pause_on" value={v} defaultChecked={p ? p.pause_on.includes(v) : true} className="h-4 w-4 accent-cx-text" /> {t}</label>
            ))}
            <label className="flex items-center gap-2 text-[13.5px] text-cx-text-2"><input type="checkbox" name="active" value="1" defaultChecked={p?.active ?? true} className="h-4 w-4 accent-cx-text" /> Policy is on</label>
          </div>
        </div>
      </div>
      <div className="flex items-center gap-3">
        <Submit className={p ? btnGhost : btnPrimary}>{p ? "Save policy" : "Add policy"}</Submit>
      </div>
    </ActionForm>
  );
}

function DeleteBtn({ id }: { id: number }) {
  return <ActionForm action={deletePolicy}><input type="hidden" name="id" value={id} /><Submit className={btnQuiet}>Remove policy</Submit></ActionForm>;
}
