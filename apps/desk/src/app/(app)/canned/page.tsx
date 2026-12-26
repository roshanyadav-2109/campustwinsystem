import { requireWorker } from "@/lib/context";
import { loose } from "@/lib/loose";
import { lookups } from "@/lib/queue";
import { PageHeader, Section, Table, td, Empty, inputCls, labelCls, btnPrimary, btnQuiet } from "@/components/ui";
import { STATUS_LABEL } from "@/lib/format";
import { ActionForm, Submit } from "@/components/action-form";
import { saveCanned, removeCanned, saveMacro, removeMacro } from "../settings/config-actions";

export const metadata = { title: "Ready replies" };
type C = { id: number; name: string; body: string; scope: string; team_id: number | null; owner_id: string | null };
type M = { id: number; name: string; reply_body: string | null; set_status: string | null; set_priority: string | null; assign_team_id: number | null; assign_me: boolean; add_tags: string[]; scope: string; owner_id: string | null };

// Replies written once and reused; macros do a reply, a status, a priority, a team and tags in one click. {requester}, {number}, {agent} and {org} fill in.
export default async function Canned() {
  const ctx = await requireWorker();
  const db = loose(ctx.db);
  const [lk, { data: canned }, { data: macros }] = await Promise.all([lookups(ctx), db.from("canned").select("id, name, body, scope, team_id, owner_id").eq("org_id", ctx.org.id).order("name"), db.from("macro").select("*").eq("org_id", ctx.org.id).order("name")]);
  const can = (owner: string | null, scope: string) => scope === "personal" ? owner === ctx.userId : ctx.isDeskAdmin || (scope === "team" && ctx.isLead);
  return (
    <div className="space-y-4">
      <PageHeader back={{ href: "/tickets", label: "Requests" }} title="Ready replies" />
      <Section flush>
        {!((canned ?? []) as C[]).length ? <Empty>No ready replies yet. Add one below.</Empty> : (
          <Table head={[{ label: "Name" }, { label: "Who can use it" }, { label: "Reply" }, { label: "" }]}>
            {((canned ?? []) as C[]).map((c) => (
              <tr key={c.id}><td className={td}>{c.name}</td><td className={td}>{c.scope === "org" ? "Everyone" : c.scope === "team" ? lk.teamNames.get(c.team_id ?? -1) ?? "A team" : "Only the writer"}</td><td className={`${td} max-w-[360px] truncate`}>{c.body}</td>
                <td className={`${td} text-right`}>{can(c.owner_id, c.scope) && <ActionForm action={removeCanned} className="inline"><input type="hidden" name="id" value={c.id} /><button className={btnQuiet}>Remove</button></ActionForm>}</td></tr>
            ))}
          </Table>
        )}
      </Section>
      <Section title="Add a ready reply" desc="{requester}, {number}, {agent} and {org} fill themselves in: the person, the request number, your name, your institution.">
        <ActionForm action={saveCanned} reset className="grid gap-3 sm:grid-cols-3">
          <div><label htmlFor="cn" className={labelCls}>Name</label><input id="cn" name="name" required maxLength={100} className={inputCls} /></div>
          <div><label htmlFor="cs" className={labelCls}>Who can use it</label><select id="cs" name="scope" className={inputCls}><option value="personal">Only me</option>{ctx.isLead && <option value="team">A team</option>}{ctx.isDeskAdmin && <option value="org">Everyone in Desk</option>}</select></div>
          <div><label htmlFor="ct" className={labelCls}>Team (if a team uses it)</label><select id="ct" name="team_id" className={inputCls}><option value="">None</option>{lk.teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></div>
          <div className="sm:col-span-3"><label htmlFor="cb" className={labelCls}>Reply</label><textarea id="cb" name="body" required rows={4} maxLength={4000} className={inputCls} defaultValue={"Dear {requester},\n\n\n\nRegards,\n{agent}, {org}"} /></div>
          <div><Submit className={btnPrimary}>Save</Submit></div>
        </ActionForm>
      </Section>
      <Section title="One-click steps" flush>
        {!((macros ?? []) as M[]).length ? <Empty>No one-click steps yet. Add one below.</Empty> : (
          <Table head={[{ label: "Name" }, { label: "What it does" }, { label: "Who can use it" }, { label: "" }]}>
            {((macros ?? []) as M[]).map((m) => (
              <tr key={m.id}><td className={td}>{m.name}</td>
                <td className={td}>{[m.reply_body && "replies", m.set_status && `status ${(STATUS_LABEL[m.set_status] ?? m.set_status).toLowerCase()}`, m.set_priority && `priority ${m.set_priority}`, m.assign_team_id && `moves to ${lk.teamNames.get(m.assign_team_id)}`, m.assign_me && "gives it to you", m.add_tags.length && `tags ${m.add_tags.join(", ")}`].filter(Boolean).join(", ")}</td>
                <td className={td}>{m.scope === "org" ? "Everyone" : "Only the writer"}</td>
                <td className={`${td} text-right`}>{can(m.owner_id, m.scope === "org" ? "org" : "personal") && <ActionForm action={removeMacro} className="inline"><input type="hidden" name="id" value={m.id} /><button className={btnQuiet}>Remove</button></ActionForm>}</td></tr>
            ))}
          </Table>
        )}
      </Section>
      <Section title="Add a one-click step" desc="Does several things to a request at once, for example replies and marks it resolved.">
        <ActionForm action={saveMacro} reset className="grid gap-3 sm:grid-cols-3">
          <div><label htmlFor="mn" className={labelCls}>Name</label><input id="mn" name="name" required maxLength={100} className={inputCls} /></div>
          <div><label htmlFor="ms" className={labelCls}>Who can use it</label><select id="ms" name="scope" className={inputCls}><option value="personal">Only me</option>{ctx.isDeskAdmin && <option value="org">Everyone in Desk</option>}</select></div>
          <div><label htmlFor="mst" className={labelCls}>Set the status</label><select id="mst" name="set_status" className={inputCls}><option value="">Leave it</option><option value="in_progress">In progress</option><option value="waiting">Waiting for their reply</option><option value="on_hold">On hold</option><option value="resolved">Resolved</option></select></div>
          <div className="sm:col-span-3"><label htmlFor="mr" className={labelCls}>Reply to send (optional)</label><textarea id="mr" name="reply_body" rows={3} maxLength={4000} className={inputCls} /></div>
          <div className="sm:col-span-3"><label htmlFor="mi" className={labelCls}>Internal note (optional)</label><input id="mi" name="internal_note" maxLength={2000} className={inputCls} /></div>
          <div><label htmlFor="mp" className={labelCls}>Set the priority</label><select id="mp" name="set_priority" className={inputCls}><option value="">Leave it</option><option value="urgent">Urgent</option><option value="high">High</option><option value="normal">Normal</option><option value="low">Low</option></select></div>
          <div><label htmlFor="mt" className={labelCls}>Move to team</label><select id="mt" name="assign_team_id" className={inputCls}><option value="">Leave it</option>{lk.teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></div>
          <div><label htmlFor="mg" className={labelCls}>Add tags (comma separated)</label><input id="mg" name="add_tags" className={inputCls} /></div>
          <label className="flex items-center gap-2 text-[13.5px] text-cx-text-2"><input type="checkbox" name="assign_me" className="accent-cx-text" /> Give it to whoever uses the step</label>
          <div><Submit className={btnPrimary}>Add step</Submit></div>
        </ActionForm>
      </Section>
    </div>
  );
}
