import { requireItOrAdmin } from "@/lib/context";
import { ItCoordinators } from "@/components/it-coordinators";
import { OfficialDomains } from "@/components/official-domains";
import { loose } from "@/lib/loose";
import { ROLE_INFO, roleLabel } from "@/lib/states";
import { fmtDate } from "@/lib/format";
import { Section, Table, td, Empty, inputCls, labelCls, btnGhost, btnQuiet } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { grantRole, revokeRole, takeHrHead } from "../actions";
import { setRoleCampuses } from "./campus-actions";
import { CampusLimit, grantCampuses, type CampusInfo } from "@/components/campus-limit";

export const metadata = { title: "Roles" };

type Row = { user_id: string; email: string; name: string; role: string; granted_at: string };

export default async function Roles() {
  const ctx = await requireItOrAdmin();
  const { data } = await loose(ctx.db).rpc("list_roles", { p_org: ctx.org.id });
  const rows = (data ?? []) as Row[];
  // the IT coordinator (0974) gives what an HR Head gives, never to themselves; the owner alone makes an HR Head
  const canGive = ctx.isOwner || ctx.isHrHead || ctx.it;
  const mayChange = (r: Row) => canGive && r.role !== "owner" && (ctx.isOwner || r.role !== "hr_head") && (ctx.isOwner || ctx.isHrHead || r.user_id !== ctx.userId);
  // campus limits (0891): only when this organisation serves two or more campuses
  const { data: ci } = await loose(ctx.db).rpc("role_campus_info", { p_org: ctx.org.id });
  const info = ci as CampusInfo | null;
  const multi = (info?.campuses.length ?? 0) >= 2;

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
      {ctx.isOwner && !ctx.isHrHead && (
        <div className="lg:col-span-2 rounded-md border border-cx-line bg-white p-4 text-[13.5px]">
          <p className="text-cx-text">You are the account owner. Owners see salary totals only. Give the HR Head role to the person who will run HR, or take it yourself if you run HR in a small organisation.</p>
          <ActionForm action={takeHrHead}>
            <Submit className={btnGhost} pending="Saving">Make me HR Head</Submit>
          </ActionForm>
        </div>
      )}
      <Section title="Who can do what" desc="One person can hold several roles. Employees and approvers need no role: they are worked out from the employee records." flush>
        {rows.length ? (
          <Table head={[{ label: "Person" }, { label: "Role" }, { label: "Since" }, { label: "" }]}>
            {rows.map((r) => (
              <tr key={r.user_id + r.role}>
                <td className={td}><span className="text-cx-text">{r.name}</span><span className="block text-[12.5px] text-cx-muted">{r.email}</span></td>
                <td className={td}>
                  {roleLabel(r.role)}
                  {multi && info && r.role !== "owner" && (
                    <CampusLimit action={setRoleCampuses} user={r.user_id} role={r.role} choices={info.campuses} chosen={grantCampuses(info, r.user_id, r.role)}
                      canEdit={mayChange(r)} />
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
            ))}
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
                <select required id="role-role" name="role" className={inputCls} defaultValue="hr_exec">
                  {ROLE_INFO.filter((r) => r.code !== "owner" && (ctx.isOwner || r.code !== "hr_head")).map((r) => <option key={r.code} value={r.code}>{r.label}</option>)}
                </select>
              </div>
              <Submit className={btnGhost} pending="Giving">Give role</Submit>
              <p className="text-[12.5px] leading-5 text-cx-muted">They sign in with Google using this email. {ctx.isOwner ? "Only you, the account owner, can make an HR Head." : "Only the account owner can make an HR Head."}</p>
            </ActionForm>
          ) : <p className="text-[13.5px] text-cx-text-2">Only the account owner, an HR Head or the IT coordinator can give roles.</p>}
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
