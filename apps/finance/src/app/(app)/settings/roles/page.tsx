import { requireItOrHead } from "@/lib/context";
import { ItCoordinators } from "@/components/it-coordinators";
import { OfficialDomains } from "@/components/official-domains";
import { loose } from "@/lib/loose";
import { coreService } from "@/lib/auth/service";
import { ROLE_INFO, roleLabel } from "@/lib/roles";
import { fmtDate } from "@/lib/format";
import { PersonAccess } from "@/components/person-access";
import { Section, Table, td, Empty, inputCls, labelCls, btnGhost, btnQuiet } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { grantRole, revokeRole } from "./actions";
import { setRoleCampuses } from "./campus-actions";
import { CampusLimit, grantCampuses, type CampusInfo } from "@/components/campus-limit";

export const metadata = { title: "People and roles" };
export const dynamic = "force-dynamic";

type Row = { user_id: string; email: string; name: string; role: string; granted_at: string };

export default async function Roles() {
  const ctx = await requireItOrHead();
  const { data } = await loose(ctx.db).rpc("list_roles", { p_org: ctx.org.id });
  const rows = (data ?? []) as Row[];
  // campus limits (0891): only when this organisation serves two or more campuses
  const { data: ci } = await loose(ctx.db).rpc("role_campus_info", { p_org: ctx.org.id });
  const info = ci as CampusInfo | null;
  const multi = (info?.campuses.length ?? 0) >= 2;
  const ids = [...new Set(rows.map((r) => r.user_id))];
  const { data: st } = ids.length ? await coreService().rpc("app_person_state", { p_users: ids }) : { data: [] };
  const state = new Map(((st ?? []) as { user_id: string; has_password: boolean; totp: number; passkeys: number; via_provider: boolean }[]).map((x) => [x.user_id, x]));
  const canGive = ctx.isOwner || ctx.isHead || ctx.it;
  // the IT coordinator (0973) gives what a Finance Head gives, never to themselves; the owner alone makes a Finance Head or an Approver
  const mayChange = (r: Row) => canGive && r.role !== "owner" && (ctx.isOwner || (r.role !== "finance_head" && r.role !== "approver"))
    && (ctx.isOwner || ctx.isHead || r.user_id !== ctx.userId);

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
      <Section title="Who can do what" desc="One person can hold several roles. The account owner has every finance right and is not listed twice." flush>
        {rows.length ? (
          <Table head={[{ label: "Person" }, { label: "Role" }, { label: "Since" }, { label: "" }]}>
            {rows.map((r) => {
              const s = state.get(r.user_id);
              return (
                <tr key={r.user_id + r.role}>
                  <td className={td}>
                    <span className="text-cx-text">{r.name}</span><span className="block text-[12.5px] text-cx-muted">{r.email}</span>
                    {ctx.isAdmin && r.user_id !== ctx.userId && s && r.role !== "owner" && <PersonAccess userId={r.user_id} hasPassword={s.has_password} steps={s.totp} viaProvider={s.via_provider} />}
                  </td>
                  <td className={td}>
                    {roleLabel(r.role)}
                    {multi && info && r.role !== "owner" && (
                      <CampusLimit action={setRoleCampuses} user={r.user_id} role={r.role} choices={info.campuses} chosen={grantCampuses(info, r.user_id, r.role)}
                        canEdit={mayChange(r) && r.role !== "approver"} />
                    )}
                  </td>
                  <td className={td}>{fmtDate(r.granted_at.slice(0, 10))}</td>
                  <td className={`${td} text-right`}>
                    {mayChange(r) && (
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
                <input id="role-email" name="email" type="email" required maxLength={200} placeholder="name@yourorganisation.in" className={inputCls} />
              </div>
              <div>
                <label htmlFor="role-role" className={labelCls}>Role</label>
                <select required id="role-role" name="role" className={inputCls} defaultValue="accountant">
                  {ROLE_INFO.filter((r) => r.code !== "owner" && (ctx.isOwner || (r.code !== "finance_head" && r.code !== "approver"))).map((r) => <option key={r.code} value={r.code}>{r.label}</option>)}
                </select>
              </div>
              <Submit className={btnGhost} pending="Giving">Give role</Submit>
              <p className="text-[12.5px] leading-5 text-cx-muted">They sign in with Google or Microsoft using this email, or you can make a set-password link for them above. {ctx.isOwner ? "Only you, the account owner, can make a Finance Head or an Approver." : "Only the account owner can make a Finance Head or an Approver."}</p>
            </ActionForm>
          ) : <p className="text-[13.5px] text-cx-text-2">Only the account owner, a Finance Head or the IT coordinator can give roles.</p>}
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
