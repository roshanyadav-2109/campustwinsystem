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

export const metadata = { title: "People and roles" };
export const dynamic = "force-dynamic";

const IT_ROLES = ["chapter_admin", "batch_admin", "moderator", "viewer"];
type Row = { user_id: string; email: string; name: string; role: string; granted_at: string; scope: { chapters?: number[]; batches?: number[]; programmes?: string[]; legacy_team?: boolean } };

export default async function Roles() {
  const ctx = await requireSettingsShell();
  const { data } = await loose(ctx.db).rpc("list_roles", { p_org: ctx.org.id });
  const rows = (data ?? []) as Row[];
  const ids = [...new Set(rows.map((r) => r.user_id))];
  const { data: st } = ids.length ? await coreService().rpc("app_person_state", { p_users: ids }) : { data: [] };
  const state = new Map(((st ?? []) as { user_id: string; has_password: boolean; totp: number; passkeys: number; via_provider: boolean }[]).map((x) => [x.user_id, x]));
  const canGive = ctx.isOwner || ctx.isOfficeAdmin || ctx.it;
  // the owner gives every role, an office admin all but office admin, the IT coordinator (0977) only chapter admin, batch
  // admin, moderator and viewer (never office admin or finance; the database checks again)
  const mayHandle = (role: string) => role !== "owner" && (ctx.isOwner || (ctx.isOfficeAdmin ? role !== "office_admin" : IT_ROLES.includes(role)));

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
      <Section title="Who can do what" desc="One person can hold several roles. The account owner has every right and is not listed twice. Alumni are not listed here: they sign in as alumni once verified." flush>
        {rows.length ? (
          <Table head={[{ label: "Person" }, { label: "Role" }, { label: "Since" }, { label: "" }]}>
            {rows.map((r) => {
              const s = state.get(r.user_id);
              return (
                <tr key={r.user_id + r.role}>
                  <td className={td}>
                    <span className="text-cx-text">{r.name}</span><span className="block text-[12.5px] text-cx-muted">{r.email}</span>
                    {r.user_id !== ctx.userId && s && r.role !== "owner" && !ctx.itOnly && <PersonAccess userId={r.user_id} hasPassword={s.has_password} steps={s.totp} viaProvider={s.via_provider} />}
                  </td>
                  <td className={td}>{roleLabel(r.role)}{r.scope?.chapters?.length ? <span className="block text-[12.5px] text-cx-muted">Chapters {r.scope.chapters.join(", ")}</span> : null}{r.scope?.batches?.length || r.scope?.programmes?.length ? <span className="block text-[12.5px] text-cx-muted">{[...(r.scope.batches ?? []), ...(r.scope.programmes ?? [])].join(", ")}</span> : null}</td>
                  <td className={td}>{fmtDate(r.granted_at.slice(0, 10))}</td>
                  <td className={`${td} text-right`}>
                    {canGive && mayHandle(r.role) && (ctx.isOwner || ctx.isOfficeAdmin || r.user_id !== ctx.userId) && (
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
              <div>
                <label htmlFor="role-email" className={labelCls}>Email</label>
                <input id="role-email" name="email" type="email" required maxLength={200} placeholder="name@yourinstitution.edu" className={inputCls} />
              </div>
              <div>
                <label htmlFor="role-role" className={labelCls}>Role</label>
                <select required id="role-role" name="role" className={inputCls} defaultValue="viewer">
                  {ROLE_INFO.filter((r) => mayHandle(r.code)).map((r) => <option key={r.code} value={r.code}>{r.label}</option>)}
                </select>
              </div>
              <div><label htmlFor="role-ch" className={labelCls}>Chapter numbers (chapter admin only)</label><input id="role-ch" name="chapters" inputMode="numeric" placeholder="3, 7" className={inputCls} /></div>
              <div><label htmlFor="role-ba" className={labelCls}>Batch years (batch admin only)</label><input id="role-ba" name="batches" inputMode="numeric" placeholder="2010, 2011" className={inputCls} /></div>
              <div><label htmlFor="role-pr" className={labelCls}>Programmes (batch admin only)</label><input id="role-pr" name="programmes" placeholder="B.Tech, MBA" className={inputCls} /></div>
              <Submit className={btnGhost} pending="Giving">Give role</Submit>
              <p className="text-[12.5px] leading-5 text-cx-muted">They sign in with Google or Microsoft using this email, or you can make a set-password link for them above. {ctx.isOwner ? "Only you, the account owner, can make an office admin." : "Only the account owner can make an office admin."}</p>
              {!ctx.isOwner && !ctx.isOfficeAdmin && ctx.it && <p className="text-[12.5px] leading-5 text-cx-muted">As IT coordinator you give and remove chapter admin, batch admin, moderator and viewer. Office admin and finance stay with the account owner. You can&apos;t change your own roles or those of the head, the main admin, owner logins or other IT coordinators.</p>}
            </ActionForm>
          ) : <p className="text-[13.5px] text-cx-text-2">Only the account owner or an office admin can give roles.</p>}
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
