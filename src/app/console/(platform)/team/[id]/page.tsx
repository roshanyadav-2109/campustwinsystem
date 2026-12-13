import { notFound } from "next/navigation";
import { can, requirePerm } from "@/lib/support";
import { member, assignTargets, when } from "@/lib/console-team";
import { roleNames } from "@/lib/console-roles";
import { assignInstitution } from "@/app/console/team-actions";
import { ZoneHeader } from "@/components/console/table";
import { Section, inputCls, btnPrimary } from "@/components/console/ui";
import { MemberForm, RemoveForm } from "@/components/console/team-forms";

export const metadata = { title: "Team member" };

// One member (1001): roles, discount limit, regions, assigned institutions, recent activity, and removing access.
export default async function MemberPage({ params }: { params: Promise<{ id: string }> }) {
  const u = await requirePerm("team.view");
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) notFound();
  const [g, targets] = await Promise.all([member(u.email, id), assignTargets()]);
  const m = g.member;
  if (!m) notFound();
  const manage = can(u, "team.manage");
  const isOwner = m.roles.includes("owner");
  const ownerLocked = isOwner && !can(u, "team.owners");
  const active = m.status === "active";
  const holdsInstitutions = m.roles.includes("csm") || m.roles.includes("onboarding");
  const holds = m.leads > 0 || m.assigned.length > 0;
  const mine = new Set(m.assigned.map((a) => a.target));

  return (
    <div className="space-y-4">
      <ZoneHeader title={m.name} sub={`${m.email} · ${active ? roleNames(m.roles) : "access ended"}${m.break_glass ? " · break-glass owner account" : ""}`} />

      <div className="grid items-start gap-4 xl:grid-cols-3">
        <div className="space-y-4 xl:col-span-2">
          {active && manage && (
            <Section title="Roles and limits">
              <MemberForm id={m.id} name={m.name} roles={m.roles} limit={m.discount_limit} regions={m.regions} canOwners={can(u, "team.owners")} ownerLocked={ownerLocked} />
            </Section>
          )}

          {active && holdsInstitutions && (
            <Section title="Assigned institutions" desc="They see everything of these institutions (every view is in the institution's access log)." flush>
              {m.assigned.length === 0 ? <p className="px-5 py-4 text-[13px] text-cx-muted">None yet.</p> : (
                <ul className="divide-y divide-cx-line">
                  {m.assigned.map((a) => (
                    <li key={a.id} className="flex items-center justify-between gap-3 px-5 py-2.5 text-[13.5px] text-cx-text">
                      {a.name}
                      {manage && <form action={assignInstitution}><input type="hidden" name="id" value={m.id} /><input type="hidden" name="target" value={a.target} /><input type="hidden" name="on" value="0" /><button className="text-[13px] text-cx-link hover:underline">Unassign</button></form>}
                    </li>
                  ))}
                </ul>
              )}
              {manage && (
                <form action={assignInstitution} className="flex flex-wrap items-center gap-2 border-t border-cx-line px-5 py-3">
                  <input type="hidden" name="id" value={m.id} /><input type="hidden" name="on" value="1" />
                  <label className="sr-only" htmlFor="as-target">Institution</label>
                  <select id="as-target" name="target" required defaultValue="" className={`${inputCls} max-w-sm`}>
                    <option value="" disabled>Choose an institution</option>
                    {targets.filter((t) => !mine.has(t.v)).map((t) => <option key={t.v} value={t.v}>{t.l}</option>)}
                  </select>
                  <button className={btnPrimary}>Assign</button>
                </form>
              )}
            </Section>
          )}

          {active && manage && !ownerLocked && m.email !== u.email && (
            <Section title="Remove access" desc="Ends their console access and every sign-in at once. Their name stays on what they did.">
              <RemoveForm id={m.id} name={m.name} holds={holds} takers={(g.takers ?? []).map((t) => ({ id: t.id, name: t.name, roles: roleNames(t.roles) }))} />
              {holds && <p className="mt-2 text-[12.5px] text-cx-muted">They hold {m.leads} leads (with their quotes) and {m.assigned.length} institution assignments: all go to the person you choose.</p>}
            </Section>
          )}
        </div>

        <div className="space-y-4">
          <Section title="Details">
            <dl className="space-y-2 text-[13px]">
              <div><dt className="text-cx-muted">Added</dt><dd className="text-cx-text">{when(m.created_at)} by {m.added_by}</dd></div>
              <div><dt className="text-cx-muted">Last seen</dt><dd className="text-cx-text">{m.last_seen_at ? when(m.last_seen_at) : "Not yet"}</dd></div>
              {m.discount_limit != null && <div><dt className="text-cx-muted">Discount limit</dt><dd className="text-cx-text">{m.discount_limit}%</dd></div>}
              {m.regions.length > 0 && <div><dt className="text-cx-muted">Regions</dt><dd className="text-cx-text">{m.regions.join(", ")}</dd></div>}
              <div><dt className="text-cx-muted">Leads</dt><dd className="text-cx-text">{m.leads} ({m.open_leads} open)</dd></div>
              {!active && <div><dt className="text-cx-muted">Access ended</dt><dd className="text-cx-text">{when(m.removed_at)}{m.removed_by ? ` by ${m.removed_by}` : ""}{m.removed_note ? `: ${m.removed_note}` : ""}{m.handed_to ? `. Handed over to ${m.handed_to}.` : ""}</dd></div>}
            </dl>
          </Section>
          <Section title="Recent activity" flush>
            {(g.activity ?? []).length === 0 ? <p className="px-5 py-4 text-[13px] text-cx-muted">Nothing yet.</p> : (
              <ul className="divide-y divide-cx-line">
                {(g.activity ?? []).map((a, i) => (
                  <li key={i} className="px-5 py-2 text-[12.5px]">
                    <span className="block text-cx-text">{a.action}{a.target ? `: ${a.target}` : ""}</span>
                    <span className="block text-cx-muted">{when(a.at)}{a.ip ? ` · ${a.ip}` : ""}{a.device ? ` · ${a.device}` : ""}</span>
                  </li>
                ))}
              </ul>
            )}
          </Section>
        </div>
      </div>
    </div>
  );
}
