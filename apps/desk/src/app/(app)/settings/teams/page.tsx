import { requireConfig } from "@/lib/context";
import { loose } from "@/lib/loose";
import { agentMap } from "@/lib/agents";
import { PageHeader, Section, inputCls, labelCls, btnPrimary, btnGhost, btnQuiet } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { saveTeam, addTeamPerson, removeTeamPerson, saveQueueRules } from "../config-actions";

export const metadata = { title: "Teams" };

// Teams are the queues: one per department or office (and campus). Members get the team's requests first; the lead is told of new ones.
export default async function Teams() {
  const ctx = await requireConfig();
  const db = loose(ctx.db);
  const [{ data: teams }, { data: members }, agents, { data: st }, { data: cc }] = await Promise.all([
    db.from("team_unit").select("id, name, department, campus_ref, campus_id, lead_user, active").eq("org_id", ctx.org.id).order("name"),
    db.from("team_member").select("team_id, user_id").eq("org_id", ctx.org.id),
    agentMap(ctx.db, ctx.org.id),
    db.from("settings").select("team_scoped, close_after_days").eq("org_id", ctx.org.id).maybeSingle(),
    db.rpc("campus_choices", { p_org: ctx.org.id }),
  ]);
  // campuses this help desk serves (0893): a pick list when there are two or more
  const campuses = (cc ?? []) as { id: number; name: string }[];
  const multi = campuses.length >= 2;
  const campusName = (id: number | null) => campuses.find((c) => c.id === id)?.name ?? null;
  const qs = (st ?? { team_scoped: false, close_after_days: 7 }) as { team_scoped: boolean; close_after_days: number };
  const t = (teams ?? []) as { id: number; name: string; department: string | null; campus_ref: string | null; campus_id: number | null; lead_user: string | null; active: boolean }[];
  const m = (members ?? []) as { team_id: number; user_id: string }[];
  return (
    <div className="space-y-4">
      <PageHeader title="Teams" />
      <Section title="Who sees requests" desc="Confidential cases are always seen only by their case team.">
        <ActionForm action={saveQueueRules} className="grid gap-3 sm:grid-cols-3">
          <label className="flex items-center gap-2 text-[13.5px] text-cx-text-2 sm:col-span-2"><input type="checkbox" name="team_scoped" defaultChecked={qs.team_scoped} className="accent-cx-text" /> Agents see only their teams&apos; requests, ones given to them, and ones with no team. Admins, leads and viewers see all.</label>
          <div><label htmlFor="close_after_days" className={labelCls}>Close resolved requests after (days, 0 = never)</label><input id="close_after_days" name="close_after_days" type="number" min={0} max={90} defaultValue={qs.close_after_days} className={inputCls} /></div>
          <div><Submit className={btnGhost}>Save</Submit></div>
        </ActionForm>
      </Section>
      <Section title="Add a team">
        <ActionForm action={saveTeam} reset className="grid gap-3 sm:grid-cols-4">
          <div><label htmlFor="name" className={labelCls}>Name</label><input id="name" name="name" required maxLength={100} className={inputCls} /></div>
          <div><label htmlFor="department" className={labelCls}>Department</label><input id="department" name="department" maxLength={100} className={inputCls} /></div>
          {multi ? (
            <div><label htmlFor="campus_id" className={labelCls}>Campus (optional)</label>
              <select id="campus_id" name="campus_id" defaultValue="" className={inputCls}><option value="">Every campus</option>{campuses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
          ) : (
            <div><label htmlFor="campus_ref" className={labelCls}>Campus (optional)</label><input id="campus_ref" name="campus_ref" maxLength={100} className={inputCls} /></div>
          )}
          <div><label htmlFor="lead_user" className={labelCls}>Lead</label><select id="lead_user" name="lead_user" className={inputCls}><option value="">No lead</option>{agents.list.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></div>
          <div><Submit className={btnPrimary}>Add team</Submit></div>
        </ActionForm>
      </Section>
      {t.map((x) => (
        <Section key={x.id} title={x.name} desc={[x.department, campusName(x.campus_id) ?? x.campus_ref].filter(Boolean).join(", ") || undefined}>
          <ActionForm action={saveTeam} className="mb-4 grid gap-3 sm:grid-cols-4">
            <input type="hidden" name="id" value={x.id} />
            <div><label htmlFor={`n${x.id}`} className={labelCls}>Name</label><input id={`n${x.id}`} name="name" defaultValue={x.name} required className={inputCls} /></div>
            <div><label htmlFor={`d${x.id}`} className={labelCls}>Department</label><input id={`d${x.id}`} name="department" defaultValue={x.department ?? ""} className={inputCls} /></div>
            {multi ? (
              <div><label htmlFor={`c${x.id}`} className={labelCls}>Campus</label>
                <select id={`c${x.id}`} name="campus_id" defaultValue={x.campus_id ?? ""} className={inputCls}><option value="">Every campus</option>{campuses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
            ) : (
              <div><label htmlFor={`c${x.id}`} className={labelCls}>Campus</label><input id={`c${x.id}`} name="campus_ref" defaultValue={x.campus_ref ?? ""} className={inputCls} /></div>
            )}
            <div><label htmlFor={`l${x.id}`} className={labelCls}>Lead</label><select id={`l${x.id}`} name="lead_user" defaultValue={x.lead_user ?? ""} className={inputCls}><option value="">No lead</option>{agents.list.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></div>
            <label className="flex items-center gap-2 text-[13.5px] text-cx-text-2"><input type="checkbox" name="active" defaultChecked={x.active} className="accent-cx-text" /> In use</label>
            <div><Submit className={btnGhost}>Save</Submit></div>
          </ActionForm>
          <p className="text-[12.5px] font-medium text-cx-text-2">Members</p>
          <ul className="mt-1 flex flex-wrap gap-2 text-[13.5px]">
            {m.filter((y) => y.team_id === x.id).map((y) => (
              <li key={y.user_id} className="flex items-center gap-2 rounded-md border border-cx-line px-2 py-1">{agents.names.get(y.user_id) ?? "Agent"}
                <ActionForm action={removeTeamPerson} className="inline"><input type="hidden" name="team_id" value={x.id} /><input type="hidden" name="user_id" value={y.user_id} /><button className={btnQuiet}>Remove</button></ActionForm></li>
            ))}
            {!m.some((y) => y.team_id === x.id) && <li className="text-cx-muted">Nobody yet.</li>}
          </ul>
          <ActionForm action={addTeamPerson} className="mt-3 flex gap-2">
            <input type="hidden" name="team_id" value={x.id} />
            <select name="user_id" aria-label="Add a person" className={inputCls}>{agents.list.filter((a) => !m.some((y) => y.team_id === x.id && y.user_id === a.id)).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
            <Submit className={btnGhost}>Add to team</Submit>
          </ActionForm>
        </Section>
      ))}
    </div>
  );
}
