import { PhoneTeam } from "@/phone/settings/team";
import { onPhone } from "@/phone/on-phone";
import { requireHead } from "@/lib/context";
import { loose } from "@/lib/loose";
import { ROLE_INFO, roleLabel } from "@/lib/roles";
import { fmtDate } from "@/lib/format";
import { Section, Table, td, tdHide, Empty, inputCls, labelCls, btnPrimary, btnQuiet, btnDanger, Facts } from "@/components/ui";
import { Panel } from "@/components/panel";
import { Face } from "@/components/dash/marks";
import { ActionForm, Submit } from "@/components/action-form";
import { OfficialDomains } from "@/components/official-domains";
import { grantRole, revokeRole } from "./actions";

export const metadata = { title: "Team and roles" };
export const dynamic = "force-dynamic";

type Row = { user_id: string; email: string; name: string; role: string; granted_at: string; scope: { programmes?: string[]; campuses?: string[] } };

// The admissions team: position accounts on the institution's own email domain. Applicants are never listed (they use the portal).
export default async function Team() {
  const ctx = await requireHead();
  const [{ data }, { data: progs }] = await Promise.all([
    loose(ctx.db).rpc("list_roles", { p_org: ctx.org.id }),
    loose(ctx.db).from("programme").select("code, name").eq("org_id", ctx.org.id).order("sort").order("name"),
  ]);
  const rows = (data ?? []) as Row[];
  const programmes = (progs ?? []) as { code: string; name: string }[];
  const mayHandle = (role: string) => role !== "owner" && (ctx.isOwner || role !== "adm_head");
  const scopeText = (s: Row["scope"]) => [
    s?.programmes?.length ? `Programmes: ${s.programmes.join(", ")}` : "", s?.campuses?.length ? `Campuses: ${s.campuses.join(", ")}` : "",
  ].filter(Boolean);

  const phone = await onPhone();
  const revoke = (r: Row, cls: string) => mayHandle(r.role) && (
    <ActionForm action={revokeRole}>
      <input type="hidden" name="user" value={r.user_id} />
      <input type="hidden" name="role" value={r.role} />
      <Submit className={cls} pending="Removing">Remove</Submit>
    </ActionForm>
  );
  const actions = (
        <>
          <Panel button="What each role does" title="Roles">
            <dl className="divide-y divide-cx-line">
              {ROLE_INFO.map((r) => (
                <div key={r.code} className="py-3 first:pt-0"><dt className="text-[13.5px] font-medium text-cx-text">{r.label}</dt><dd className="text-[13px] leading-5 text-cx-text-2">{r.what}</dd></div>
              ))}
            </dl>
          </Panel>
          <Panel button="Give a role" title="Give a role" className={btnPrimary}>
            <ActionForm action={grantRole} reset className="space-y-4">
              <div><label htmlFor="role-email" className={labelCls}>Position account email <span className="text-cx-bad" aria-hidden="true">*</span></label>
                <input id="role-email" name="email" type="email" required maxLength={200} placeholder="counsellor1@yourcollege.edu" className={inputCls} /></div>
              <div><label htmlFor="role-role" className={labelCls}>Role <span className="text-cx-bad" aria-hidden="true">*</span></label>
                <select required id="role-role" name="role" className={inputCls} defaultValue="counsellor">
                  {ROLE_INFO.filter((r) => mayHandle(r.code)).map((r) => <option key={r.code} value={r.code}>{r.label}</option>)}
                </select></div>
              {programmes.length > 0 && (
                <fieldset><legend className={labelCls}>Programmes (counsellor or verifier; none = all)</legend>
                  <div className="max-h-40 space-y-1.5 overflow-y-auto">{programmes.map((p) => <label key={p.code} className="flex items-center gap-2 text-[13px] text-cx-text-2"><input type="checkbox" name="programmes" value={p.code} className="h-4 w-4 accent-[#2b4fd8]" />{p.name} ({p.code})</label>)}</div>
                </fieldset>
              )}
              {ctx.campuses.length > 0 && (
                <fieldset><legend className={labelCls}>Campuses (counsellor or verifier; none = all)</legend>
                  <div className="space-y-1.5">{ctx.campuses.map((c) => <label key={c} className="flex items-center gap-2 text-[13px] text-cx-text-2"><input type="checkbox" name="campuses" value={c} className="h-4 w-4 accent-[#2b4fd8]" />{c}</label>)}</div>
                </fieldset>
              )}
              <p className="text-[12.5px] text-cx-muted">Only emails on your official domains. {ctx.isOwner ? "Only you, the account owner, can make an admissions head." : "Only the account owner can make an admissions head."}</p>
              <Submit className={btnPrimary} pending="Giving">Give role</Submit>
            </ActionForm>
          </Panel>
        </>
  );
  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
      {phone && rows.length ? (
        <PhoneTeam right={actions} rows={rows.map((r) => ({ key: r.user_id + r.role, name: r.name, email: r.email, role: roleLabel(r.role), sheet: <><Facts rows={[["Email", r.email], ["Role", roleLabel(r.role)], ["Since", fmtDate(r.granted_at.slice(0, 10))], ...scopeText(r.scope).map((t): [string, string] => ["Limited to", t])]} /><div className="mt-5">{revoke(r, btnDanger)}</div></> }))} />
      ) : (
      <Section title="Team" flush right={actions}>
        {rows.length ? (
          <Table head={[{ label: "Account" }, { label: "Role" }, { label: "Since", hide: true }, { label: "" }]}>
            {rows.map((r) => (
              <tr key={r.user_id + r.role}>
                <td className={td}><span className="flex items-center gap-2.5"><Face name={r.name} size={32} /><span className="min-w-0"><span className="block truncate font-medium">{r.name}</span><span className="block max-w-[130px] truncate text-[12.5px] text-cx-muted sm:max-w-none">{r.email}</span></span></span></td>
                <td className={td}>{roleLabel(r.role)}{scopeText(r.scope).map((t) => <span key={t} className="block text-[12.5px] text-cx-muted">{t}</span>)}</td>
                <td className={`${tdHide} whitespace-nowrap`}>{fmtDate(r.granted_at.slice(0, 10))}</td>
                <td className={`${td} text-right`}>
                  {revoke(r, btnQuiet)}
                </td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No roles yet</Empty>}
      </Section>
      )}
      <OfficialDomains db={ctx.db} orgId={ctx.org.id} />
    </div>
  );
}
