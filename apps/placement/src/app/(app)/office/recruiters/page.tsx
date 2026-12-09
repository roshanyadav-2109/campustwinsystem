import { requireStaff } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtDate } from "@/lib/format";
import { DRIVE_STATUS, istShort } from "@/lib/drive";
import { RECRUITER_FIELDS, RECRUITER_ROLE, INVITE_STATUS } from "@/lib/recruiter";
import { PageHeader, Section, Empty, Status, Table, td, inputBase, inputCls, labelCls, btnPrimary, btnGhost, btnQuiet } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { InviteLink } from "./invite-link";
import { decideSlots, inviteRecruiter, revokeInvite, saveRecruiterSettings, setRecruiterActive, shareDrive } from "./actions";

export const metadata = { title: "Recruiters" };
export const dynamic = "force-dynamic";

type User = { id: number; company: string; name: string | null; email: string | null; role: string; active: boolean; deactivated_reason: string | null };
type Invite = { id: number; company: string; email: string; name: string | null; role: string; status: string; expires_at: string };
type Setting = { fields: string[]; contact_after: string; allow_jobs: boolean; allow_results: boolean; allow_slots: boolean; allow_offers: boolean };
type Drive = { id: number; title: string | null; company_id: number; status: string; starts_on: string | null };
type Slot = { id: number; round_id: number; application_id: number; starts_at: string; meet_url: string | null };

export default async function OfficeRecruiters() {
  const c = await requireStaff();
  const L = loose(c.db);
  const [list, companies, setting, drives, shares, slots] = await Promise.all([
    L.rpc("recruiter_list", { p_org: c.org.id, p_company: null }),
    L.from("company").select("id, name, status").eq("org_id", c.org.id).neq("status", "blacklisted").order("name").limit(1000),
    L.from("recruiter_setting").select("*").eq("org_id", c.org.id).maybeSingle(),
    L.from("drive").select("id, title, company_id, status, starts_on").eq("org_id", c.org.id).neq("status", "cancelled").order("starts_on", { ascending: false }).limit(100),
    L.from("drive_share").select("drive_id, open").eq("org_id", c.org.id),
    L.from("slot").select("id, round_id, application_id, starts_at, meet_url").eq("org_id", c.org.id).eq("approved", false).eq("status", "scheduled").order("starts_at").limit(200),
  ]);
  const users = (list.data?.users ?? []) as User[];
  const invites = (list.data?.invites ?? []) as Invite[];
  const cos = (companies.data ?? []) as { id: number; name: string }[];
  const coName = new Map(cos.map((x) => [x.id, x.name]));
  const s = (setting.data ?? { fields: ["full_name", "programme", "branch", "batch_year", "cgpa", "resume"], contact_after: "shortlisted", allow_jobs: true, allow_results: true, allow_slots: true, allow_offers: false }) as Setting;
  const open = new Map(((shares.data ?? []) as { drive_id: number; open: boolean }[]).map((x) => [x.drive_id, x.open]));
  const ds = (drives.data ?? []) as Drive[];
  const pending = (slots.data ?? []) as Slot[];
  // names for the waiting interview times (two small reads, office row security applies)
  const appIds = [...new Set(pending.map((p) => p.application_id))];
  const roundIds = [...new Set(pending.map((p) => p.round_id))];
  const [apps, rounds] = await Promise.all([
    appIds.length ? L.from("application").select("id, student_id").in("id", appIds) : Promise.resolve({ data: [] }),
    roundIds.length ? L.from("round").select("id, name").in("id", roundIds) : Promise.resolve({ data: [] }),
  ]);
  const stuIds = [...new Set(((apps.data ?? []) as { student_id: number }[]).map((a) => a.student_id))];
  const studs = stuIds.length ? await L.from("student").select("id, full_name").in("id", stuIds) : { data: [] };
  const sName = new Map(((studs.data ?? []) as { id: number; full_name: string }[]).map((x) => [x.id, x.full_name]));
  const aName = new Map(((apps.data ?? []) as { id: number; student_id: number }[]).map((a) => [a.id, sName.get(a.student_id) ?? "Student"]));
  const rName = new Map(((rounds.data ?? []) as { id: number; name: string }[]).map((r) => [r.id, r.name]));

  return (
    <div className="space-y-4">
      <PageHeader title="Recruiters" sub="Company HR people you invite. They see only drives you open to them, and only students who agreed to share their details for that drive." />
      <InviteLink />
      <Section title="Invite a recruiter" desc="Email delivery is off: you get a link to send yourself. It works once, for 7 days, and only for the invited email.">
        {cos.length ? (
          <ActionForm action={inviteRecruiter} reset className="grid gap-3 md:grid-cols-4">
            <div><label htmlFor="ic" className={labelCls}>Company</label><select id="ic" name="company" required className={inputCls}>{cos.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></div>
            <div><label htmlFor="ie" className={labelCls}>Work email</label><input id="ie" name="email" type="email" required maxLength={254} className={inputCls} /></div>
            <div><label htmlFor="in" className={labelCls}>Name</label><input id="in" name="name" maxLength={150} className={inputCls} /></div>
            <div><label htmlFor="ir" className={labelCls}>Role</label><select id="ir" name="role" className={inputCls}><option value="member">Member</option><option value="company_admin">Company admin (can remove colleagues)</option></select></div>
            <div><Submit className={btnPrimary}>Make invitation</Submit></div>
          </ActionForm>
        ) : <Empty>Add the company first under Companies.</Empty>}
      </Section>
      <Section title="Recruiters" flush>
        {users.length ? (
          <Table head={[{ label: "Name" }, { label: "Company" }, { label: "Email" }, { label: "Role" }, { label: "" }]}>
            {users.map((u) => (
              <tr key={u.id}><td className={td}>{u.name ?? ""}</td><td className={td}>{u.company}</td><td className={td}>{u.email ?? ""}</td><td className={td}>{RECRUITER_ROLE[u.role] ?? u.role}</td>
                <td className={td}>{u.active ? (
                  <ActionForm action={setRecruiterActive} className="flex gap-2"><input type="hidden" name="id" value={u.id} /><input type="hidden" name="on" value="0" />
                    <label className="inline-flex items-center gap-1.5 text-[12.5px] text-cx-muted">Reason <input name="reason" required placeholder="Reason" aria-label="Reason" className={inputBase + " w-36"} /></label><Submit className={btnQuiet}>Remove access</Submit></ActionForm>
                ) : (
                  <ActionForm action={setRecruiterActive} className="flex items-center gap-2"><input type="hidden" name="id" value={u.id} /><input type="hidden" name="on" value="1" />
                    <Status tone="off">No access</Status><Submit className={btnQuiet}>Give back</Submit></ActionForm>
                )}</td></tr>
            ))}
          </Table>
        ) : <Empty>No recruiter has accepted an invitation yet.</Empty>}
      </Section>
      {invites.length > 0 && (
        <Section title="Invitations" flush>
          <Table head={[{ label: "Email" }, { label: "Company" }, { label: "Role" }, { label: "Expires" }, { label: "Status" }, { label: "" }]}>
            {invites.map((i) => (
              <tr key={i.id}><td className={td}>{i.email}{i.name ? <div className="text-[12.5px] text-cx-muted">{i.name}</div> : null}</td><td className={td}>{i.company}</td><td className={td}>{RECRUITER_ROLE[i.role] ?? i.role}</td>
                <td className={td}>{fmtDate(i.expires_at.slice(0, 10))}</td><td className={td}><Status tone={i.status === "accepted" ? "ok" : i.status === "pending" ? "warn" : "off"}>{INVITE_STATUS[i.status] ?? i.status}</Status></td>
                <td className={td}>{i.status === "pending" && <ActionForm action={revokeInvite}><input type="hidden" name="id" value={i.id} /><Submit className={btnQuiet}>Withdraw</Submit></ActionForm>}</td></tr>
            ))}
          </Table>
        </Section>
      )}
      <Section title="Drives open to recruiters" desc="A company's recruiters see a drive only after you open it here." flush>
        {ds.length ? (
          <Table head={[{ label: "Drive" }, { label: "Company" }, { label: "Starts" }, { label: "Status" }, { label: "Recruiters" }]}>
            {ds.map((d) => (
              <tr key={d.id}><td className={td}>{d.title ?? "Drive"}</td><td className={td}>{coName.get(d.company_id) ?? ""}</td><td className={td}>{fmtDate(d.starts_on)}</td><td className={td}>{DRIVE_STATUS[d.status] ?? d.status}</td>
                <td className={td}><ActionForm action={shareDrive} className="flex items-center gap-2"><input type="hidden" name="drive" value={d.id} /><input type="hidden" name="open" value={open.get(d.id) ? "0" : "1"} />
                  <Status tone={open.get(d.id) ? "ok" : "off"}>{open.get(d.id) ? "Open" : "Closed"}</Status><Submit className={btnQuiet}>{open.get(d.id) ? "Close" : "Open"}</Submit></ActionForm></td></tr>
            ))}
          </Table>
        ) : <Empty>No drives yet.</Empty>}
      </Section>
      {pending.length > 0 && (
        <Section title="Interview times proposed by recruiters" flush>
          <ActionForm action={decideSlots}>
            <Table head={[{ label: "" }, { label: "Student" }, { label: "Round" }, { label: "Time" }, { label: "Link" }]}>
              {pending.map((p) => (
                <tr key={p.id}><td className={td}><input type="checkbox" name="slot" value={p.id} aria-label="Select" /></td><td className={td}>{aName.get(p.application_id) ?? "Student"}</td>
                  <td className={td}>{rName.get(p.round_id) ?? ""}</td><td className={td}>{istShort(p.starts_at)}</td><td className={td}>{p.meet_url ?? ""}</td></tr>
              ))}
            </Table>
            <div className="flex gap-3 border-t border-cx-line p-4">
              <button name="approve" value="1" className={btnPrimary}>Confirm ticked</button>
              <button name="approve" value="0" className={btnGhost}>Turn down ticked</button>
            </div>
          </ActionForm>
        </Section>
      )}
      {c.isHead && (
        <Section title="What recruiters may see and do" desc="Applies to every company. Date of birth, gender and ID numbers are never shown.">
          <ActionForm action={saveRecruiterSettings} className="space-y-3">
            <fieldset><legend className={labelCls}>Student fields</legend>
              <div className="grid gap-1 md:grid-cols-3">
                {RECRUITER_FIELDS.map(([k, v]) => <label key={k} className="flex items-center gap-2 text-[13.5px]"><input type="checkbox" name="field" value={k} defaultChecked={s.fields.includes(k)} />{v}</label>)}
              </div></fieldset>
            <div><label htmlFor="ca" className={labelCls}>Email and phone</label>
              <select id="ca" name="contact_after" defaultValue={s.contact_after} className={inputBase}><option value="shortlisted">After shortlisting, if the student agrees</option><option value="never">Never</option></select></div>
            <div className="grid gap-1 md:grid-cols-2">
              <label className="flex items-center gap-2 text-[13.5px]"><input type="checkbox" name="jobs" value="1" defaultChecked={s.allow_jobs} />Recruiters may post jobs (you approve them)</label>
              <label className="flex items-center gap-2 text-[13.5px]"><input type="checkbox" name="results" value="1" defaultChecked={s.allow_results} />Recruiters may record round results</label>
              <label className="flex items-center gap-2 text-[13.5px]"><input type="checkbox" name="slots" value="1" defaultChecked={s.allow_slots} />Recruiters may propose interview times (you confirm)</label>
              <label className="flex items-center gap-2 text-[13.5px]"><input type="checkbox" name="offers" value="1" defaultChecked={s.allow_offers} />Recruiters may record offers</label>
            </div>
            <Submit className={btnPrimary}>Save</Submit>
          </ActionForm>
        </Section>
      )}
    </div>
  );
}
