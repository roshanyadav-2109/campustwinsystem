import { requireSettingsShell } from "@/lib/context";
import { loose } from "@/lib/loose";
import { coreService } from "@/lib/auth/service";
import { ROLE_INFO, roleLabel } from "@/lib/roles";
import { fmtDate } from "@/lib/format";
import { PersonAccess } from "@/components/person-access";
import { Section, Table, td, Empty, inputCls, labelCls, btnGhost, btnQuiet } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { ItCoordinators } from "@/components/it-coordinators";
import { OfficialDomains } from "@/components/official-domains";
import { grantRole, revokeRole } from "./actions";

export const metadata = { title: "Team and roles" };
export const dynamic = "force-dynamic";

type Row = { user_id: string; email: string; name: string; role: string; granted_at: string; scope: { programmes?: string[]; campuses?: string[]; departments?: string[]; companies?: number[] } };

// The placement team. Students and recruiters are not listed: students claim their own record, recruiters accept an invitation.
export default async function Team() {
  const ctx = await requireSettingsShell();
  const { data } = await loose(ctx.db).rpc("list_roles", { p_org: ctx.org.id });
  const rows = (data ?? []) as Row[];
  const ids = [...new Set(rows.map((r) => r.user_id))];
  const { data: st } = ids.length ? await coreService().rpc("app_person_state", { p_users: ids }) : { data: [] };
  const state = new Map(((st ?? []) as { user_id: string; has_password: boolean; totp: number; via_provider: boolean }[]).map((x) => [x.user_id, x]));
  const canGive = ctx.isHead || ctx.it;
  // the owner gives every role, a TPO head all but TPO head, the IT coordinator (0978) coordinator, faculty coordinator and
  // viewer (never TPO head; the database checks again)
  const mayHandle = (role: string) => role !== "owner" && (ctx.isOwner || (ctx.isHead ? role !== "tpo_head" : ["coordinator", "faculty_coordinator", "viewer"].includes(role)));
  const scopeText = (s: Row["scope"]) => [
    s?.departments?.length ? `Departments: ${s.departments.join(", ")}` : "", s?.programmes?.length ? `Programmes: ${s.programmes.join(", ")}` : "",
    s?.campuses?.length ? `Campuses: ${s.campuses.join(", ")}` : "", s?.companies?.length ? `${s.companies.length} companies` : "",
  ].filter(Boolean).join(" · ");

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
      <Section title="Who can do what" desc="One person can hold several roles. Students and recruiters are not listed here." flush>
        {rows.length ? (
          <Table head={[{ label: "Person" }, { label: "Role" }, { label: "Since" }, { label: "" }]}>
            {rows.map((r) => {
              const s = state.get(r.user_id);
              return (
                <tr key={r.user_id + r.role} className="align-top">
                  <td className={td}>
                    <span className="text-cx-text">{r.name}</span><span className="block text-[12.5px] text-cx-muted">{r.email}</span>
                    {r.user_id !== ctx.userId && s && r.role !== "owner" && ctx.isHead && <PersonAccess userId={r.user_id} hasPassword={s.has_password} steps={s.totp} viaProvider={s.via_provider} />}
                  </td>
                  <td className={td}>{roleLabel(r.role)}{scopeText(r.scope) && <span className="block text-[12.5px] text-cx-muted">{scopeText(r.scope)}</span>}</td>
                  <td className={td}>{fmtDate(r.granted_at.slice(0, 10))}</td>
                  <td className={`${td} text-right`}>
                    {canGive && mayHandle(r.role) && (ctx.isHead || r.user_id !== ctx.userId) && (
                      <ActionForm action={revokeRole}>
                        <input type="hidden" name="user" value={r.user_id} />
                        <input type="hidden" name="role" value={r.role} />
                        <Submit className={btnQuiet} pending="Removing">Remove</Submit>
                      </ActionForm>
                    )}
                  </td>
                </tr>
              );
            })}
          </Table>
        ) : <Empty>No roles yet.</Empty>}
      </Section>

      <div className="space-y-4">
        <Section title="Give a role">
          {canGive ? (
            <ActionForm action={grantRole} reset className="space-y-3">
              <div><label htmlFor="role-email" className={labelCls}>Email</label>
                <input id="role-email" name="email" type="email" required maxLength={200} placeholder="name@yourcollege.edu" className={inputCls} /></div>
              <div><label htmlFor="role-role" className={labelCls}>Role</label>
                <select required id="role-role" name="role" className={inputCls} defaultValue="coordinator">
                  {ROLE_INFO.filter((r) => mayHandle(r.code)).map((r) => <option key={r.code} value={r.code}>{r.label}</option>)}
                </select></div>
              {ctx.departments.length > 0 && (
                <fieldset><legend className={labelCls}>Departments (faculty coordinator)</legend>
                  <div className="max-h-32 space-y-1 overflow-y-auto">{ctx.departments.map((d) => <label key={d} className="flex items-center gap-2 text-[13px] text-cx-text-2"><input type="checkbox" name="departments" value={d} className="h-4 w-4 accent-cx-text" />{d}</label>)}</div>
                </fieldset>
              )}
              {ctx.campuses.length > 0 && (
                <fieldset><legend className={labelCls}>Campuses (coordinator; none = all)</legend>
                  <div className="space-y-1">{ctx.campuses.map((c) => <label key={c} className="flex items-center gap-2 text-[13px] text-cx-text-2"><input type="checkbox" name="campuses" value={c} className="h-4 w-4 accent-cx-text" />{c}</label>)}</div>
                </fieldset>
              )}
              <div><label htmlFor="role-pr" className={labelCls}>Programmes (optional, comma separated)</label><input id="role-pr" name="programmes" placeholder="B.Tech CSE, MBA" className={inputCls} /></div>
              <Submit className={btnGhost} pending="Giving">Give role</Submit>
              <p className="text-[12.5px] leading-5 text-cx-muted">They sign in with Google or Microsoft using this email, or you make a set-password link for them in the list. {ctx.isOwner ? "Only you, the account owner, can make a TPO head." : "Only the account owner can make a TPO head."}</p>
              {!ctx.isHead && ctx.it && <p className="text-[12.5px] leading-5 text-cx-muted">As IT coordinator you give and remove coordinator, faculty coordinator and viewer. You can&apos;t change your own roles or those of the head, the main admin, owner logins or other IT coordinators.</p>}
            </ActionForm>
          ) : <p className="text-[13.5px] text-cx-text-2">Only a TPO head can give roles.</p>}
        </Section>
        <ItCoordinators ctx={ctx} />
        <OfficialDomains db={ctx.db} orgId={ctx.org.id} />
        <Section title="What each role does">
          <dl className="space-y-2.5">
            {ROLE_INFO.map((r) => (
              <div key={r.code}><dt className="text-[13.5px] font-medium text-cx-text">{r.label}</dt><dd className="text-[12.5px] leading-5 text-cx-muted">{r.what}</dd></div>
            ))}
          </dl>
        </Section>
      </div>
    </div>
  );
}
