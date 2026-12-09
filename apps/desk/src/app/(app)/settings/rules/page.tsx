import { requireAdmin } from "@/lib/context";
import { loose } from "@/lib/loose";
import { lookups } from "@/lib/queue";
import { PageHeader, Section, Table, td, Empty, inputCls, labelCls, btnPrimary, btnQuiet } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { saveRule, removeRule } from "../config-actions";

export const metadata = { title: "Assignment rules" };
type R = { id: number; name: string; sort: number; match: Record<string, unknown>; action: string; team_id: number | null; user_id: string | null };

const ACTION: Record<string, string> = { team: "Send to the team", user: "Assign to a person", round_robin: "Share in turn within the team", least_loaded: "Give to the least busy person in the team" };

// Rules run when a request arrives, in order, and the first match wins. A request no rule matches goes to its type's usual team.
export default async function Rules() {
  const ctx = await requireAdmin();
  const lk = await lookups(ctx);
  const { data } = await loose(ctx.db).from("assign_rule").select("id, name, sort, match, action, team_id, user_id").eq("org_id", ctx.org.id).order("sort").order("id");
  const rules = (data ?? []) as R[];
  const describe = (m: Record<string, unknown>) => Object.entries(m).map(([k, v]) => k === "type_id" ? `type ${lk.typeNames.get(Number(v)) ?? v}` : k === "keywords" ? `words ${(v as string[]).join(" or ")}` : `${k} ${v}`).join(", ") || "every request";
  return (
    <div className="space-y-4">
      <PageHeader title="Assignment rules" sub="Who gets a request when it arrives" />
      <Section title="Add a rule">
        <ActionForm action={saveRule} reset className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div><label htmlFor="name" className={labelCls}>Name</label><input id="name" name="name" required maxLength={100} className={inputCls} /></div>
          <div><label htmlFor="sort" className={labelCls}>Order (lower runs first)</label><input id="sort" name="sort" type="number" defaultValue={100} className={inputCls} /></div>
          <div><label htmlFor="type_id" className={labelCls}>If the type is</label><select id="type_id" name="type_id" className={inputCls}><option value="">Any</option>{lk.types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></div>
          <div><label htmlFor="kind" className={labelCls}>If the kind is</label><select id="kind" name="kind" className={inputCls}><option value="">Any</option><option value="request">Request</option><option value="complaint">Complaint</option><option value="grievance">Grievance</option><option value="incident">Incident</option></select></div>
          <div><label htmlFor="priority" className={labelCls}>If the priority is</label><select id="priority" name="priority" className={inputCls}><option value="">Any</option><option value="urgent">Urgent</option><option value="high">High</option><option value="normal">Normal</option><option value="low">Low</option></select></div>
          <div><label htmlFor="source" className={labelCls}>If it came by</label><select id="source" name="source" className={inputCls}><option value="">Any</option><option value="web">Help page</option><option value="email">Email</option><option value="agent">Logged by staff</option><option value="api">Linked product</option></select></div>
          <div><label htmlFor="campus" className={labelCls}>If the campus is</label><input id="campus" name="campus" maxLength={100} className={inputCls} /></div>
          <div><label htmlFor="keywords" className={labelCls}>If it mentions (comma separated)</label><input id="keywords" name="keywords" className={inputCls} /></div>
          <div><label htmlFor="action" className={labelCls}>Then</label><select id="action" name="action" className={inputCls}>{Object.entries(ACTION).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
          <div><label htmlFor="team_id" className={labelCls}>Team</label><select id="team_id" name="team_id" data-req-if="action!=user" className={inputCls}><option value="">Choose</option>{lk.teams.filter((t) => t.active).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></div>
          <div><label htmlFor="user_id" className={labelCls}>Person (for assign to a person)</label><select id="user_id" name="user_id" data-req-if="action=user" className={inputCls}><option value="">None</option>{lk.agents.list.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></div>
          <div className="flex items-end"><Submit className={btnPrimary}>Add rule</Submit></div>
        </ActionForm>
      </Section>
      <Section flush>
        {rules.length === 0 ? <Empty>No rules yet. Requests go to their type&apos;s usual team.</Empty> : (
          <Table head={[{ label: "Order" }, { label: "Rule" }, { label: "When" }, { label: "Then" }, { label: "" }]}>
            {rules.map((r) => (
              <tr key={r.id}><td className={td}>{r.sort}</td><td className={td}>{r.name}</td><td className={td}>{describe(r.match)}</td>
                <td className={td}>{ACTION[r.action]}{r.team_id ? `: ${lk.teamNames.get(r.team_id) ?? ""}` : ""}{r.user_id ? `: ${lk.agents.names.get(r.user_id) ?? ""}` : ""}</td>
                <td className={`${td} text-right`}><ActionForm action={removeRule} className="inline"><input type="hidden" name="id" value={r.id} /><button className={btnQuiet}>Remove</button></ActionForm></td></tr>
            ))}
          </Table>
        )}
      </Section>
    </div>
  );
}
