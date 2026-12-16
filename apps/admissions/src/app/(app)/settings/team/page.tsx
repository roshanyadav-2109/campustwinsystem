import { requireHead } from "@/lib/context";
import { loose } from "@/lib/loose";
import { ROLE_INFO, roleLabel } from "@/lib/roles";
import { fmtDate } from "@/lib/format";
import { Section, Table, td, Empty, inputCls, labelCls, btnGhost, btnQuiet } from "@/components/ui";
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
  ].filter(Boolean).join(" · ");

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
      <Section title="Who can do what" desc="One account can hold several roles. Use position accounts (admissions@, counsellor1@), not personal emails." flush>
        {rows.length ? (
          <Table head={[{ label: "Account" }, { label: "Role" }, { label: "Since" }, { label: "" }]}>
            {rows.map((r) => (
              <tr key={r.user_id + r.role} className="align-top">
                <td className={td}><span className="text-cx-text">{r.name}</span><span className="block text-[12.5px] text-cx-muted">{r.email}</span></td>
                <td className={td}>{roleLabel(r.role)}{scopeText(r.scope) && <span className="block text-[12.5px] text-cx-muted">{scopeText(r.scope)}</span>}</td>
                <td className={td}>{fmtDate(r.granted_at.slice(0, 10))}</td>
                <td className={`${td} text-right`}>
                  {mayHandle(r.role) && (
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
          <ActionForm action={grantRole} reset className="space-y-3">
            <div><label htmlFor="role-email" className={labelCls}>Position account email <span className="text-cx-bad" aria-hidden="true">*</span></label>
              <input id="role-email" name="email" type="email" required maxLength={200} placeholder="counsellor1@yourcollege.edu" className={inputCls} /></div>
            <div><label htmlFor="role-role" className={labelCls}>Role <span className="text-cx-bad" aria-hidden="true">*</span></label>
              <select required id="role-role" name="role" className={inputCls} defaultValue="counsellor">
                {ROLE_INFO.filter((r) => mayHandle(r.code)).map((r) => <option key={r.code} value={r.code}>{r.label}</option>)}
              </select></div>
            {programmes.length > 0 && (
              <fieldset><legend className={labelCls}>Programmes (counsellor or verifier; none = all)</legend>
                <div className="max-h-40 space-y-1 overflow-y-auto">{programmes.map((p) => <label key={p.code} className="flex items-center gap-2 text-[13px] text-cx-text-2"><input type="checkbox" name="programmes" value={p.code} className="h-4 w-4 accent-cx-text" />{p.name} ({p.code})</label>)}</div>
              </fieldset>
            )}
            {ctx.campuses.length > 0 && (
              <fieldset><legend className={labelCls}>Campuses (counsellor or verifier; none = all)</legend>
                <div className="space-y-1">{ctx.campuses.map((c) => <label key={c} className="flex items-center gap-2 text-[13px] text-cx-text-2"><input type="checkbox" name="campuses" value={c} className="h-4 w-4 accent-cx-text" />{c}</label>)}</div>
              </fieldset>
            )}
            <Submit className={btnGhost} pending="Giving">Give role</Submit>
            <p className="text-[12.5px] leading-5 text-cx-muted">The account signs in with Google or Microsoft. Only emails on the institution&apos;s official domains are accepted. {ctx.isOwner ? "Only you, the account owner, can make an admissions head." : "Only the account owner can make an admissions head."}</p>
          </ActionForm>
        </Section>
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
