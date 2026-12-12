import { redirect } from "next/navigation";
import { getOpsCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtDate, todayIST } from "@/lib/format";
import { PageHeader, Section, Empty, Table, td, inputCls, inputBase, labelCls, btnPrimary, btnGhost, btnQuiet } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { setGrant, endGrant, addTitles } from "../units/actions";
import { withPeople, staffLink } from "@/lib/attach-people";
import { ItCoordinators } from "@/components/it-coordinators";
import { OfficialDomains } from "@/components/official-domains";

export const metadata = { title: "Heads and staff" };

const ROLES: { key: string; label: string; note: string }[] = [
  { key: "ops_head", label: "Operations Head", note: "Every area; manages units and head roles" },
  { key: "hostel_head", label: "Chief Warden", note: "Every hostel and block" },
  { key: "mess_head", label: "Mess Manager (head)", note: "Every mess" },
  { key: "transport_head", label: "Transport head", note: "Every route group, bus and crew" },
  { key: "library_head", label: "Head Librarian", note: "Every library branch" },
  { key: "front_desk_head", label: "Front desk head", note: "Every gate and desk" },
  { key: "facilities_head", label: "Facilities Manager", note: "Facilities, maintenance and assets" },
  { key: "inventory_head", label: "Stores head", note: "Every store and the asset registers" },
];
const LABEL = Object.fromEntries(ROLES.map((r) => [r.key, r.label]));
type Grant = { id: number; staff_id: number; role: string; starts_on: string; ends_on: string | null; staff: { full_name: string } | null };

// Area heads see and run every unit of their area. Schools give these here; colleges and universities can also use
// CampusTwin positions (Chief Warden, Mess Manager ...), which count the same.
export default async function People() {
  const ctx = await getOpsCtx();
  if (!ctx.admin && !ctx.roles.includes("management")) redirect("/home");
  const db = loose(ctx.db);
  // every role here is a head role: the IT coordinator alone (0975) does not give them; unit staff and viewers are given on Units
  const canEdit = ctx.admin && !ctx.readOnly && !ctx.itOnly;
  const [{ data }, { data: opts }] = await Promise.all([
    withPeople(db, db.schema("ops").from("ops_role_grant").select("id, staff_id, role, starts_on, ends_on").order("role"), [staffLink("staff_id", "staff")]),
    canEdit ? db.rpc("ops_staff_options") : Promise.resolve({ data: [] }),
  ]);
  const today = todayIST();
  const grants = (data ?? []) as Grant[];
  const current = grants.filter((g) => !g.ends_on || g.ends_on >= today);
  const past = grants.filter((g) => g.ends_on && g.ends_on < today);
  const people = ((opts ?? []) as { id: number; full_name: string; employee_code: string | null }[]).filter((p) => p.id !== ctx.staff.id);
  const canGiveTop = ctx.roles.includes("principal") || ctx.roles.includes("office");

  return (
    <>
      <PageHeader title="Heads and staff" sub="Heads see every unit of their area. Everyone else works only in the units they are assigned to (see Units)." />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-4">
          <Section title="Area heads" flush>
            {current.length ? (
              <Table head={[{ label: "Name" }, { label: "Role" }, { label: "From" }, { label: "Until" }, { label: "" }]}>
                {current.map((g) => (
                  <tr key={g.id}>
                    <td className={td}><span className="text-cx-text">{g.staff?.full_name ?? `Staff ${g.staff_id}`}</span></td>
                    <td className={td}>{LABEL[g.role] ?? g.role}</td>
                    <td className={td}>{fmtDate(g.starts_on)}</td>
                    <td className={td}>{g.ends_on ? fmtDate(g.ends_on) : "No end date"}</td>
                    <td className={`${td} text-right`}>
                      {canEdit && g.staff_id !== ctx.staff.id && (g.role !== "ops_head" || canGiveTop) && (
                        <ActionForm action={endGrant}><input type="hidden" name="id" value={g.id} /><Submit className={btnQuiet} pending="Saving">End</Submit></ActionForm>
                      )}
                    </td>
                  </tr>
                ))}
              </Table>
            ) : <Empty>No area heads yet. The office and the principal already see everything.</Empty>}
          </Section>
          {past.length > 0 && (
            <Section title="Earlier heads" flush>
              <Table head={[{ label: "Name" }, { label: "Role" }, { label: "From" }, { label: "Until" }]}>
                {past.map((g) => <tr key={g.id}><td className={td}>{g.staff?.full_name}</td><td className={td}>{LABEL[g.role] ?? g.role}</td><td className={td}>{fmtDate(g.starts_on)}</td><td className={td}>{fmtDate(g.ends_on)}</td></tr>)}
              </Table>
            </Section>
          )}
          <Section title="Who already sees what">
            <ul className="space-y-1.5 text-[13.5px] leading-6 text-cx-text-2">
              <li>The office changes every area; the principal changes every area except transport and the library (as in CampusTwin).</li>
              <li>Management and the principal can look at every area.</li>
              <li>The transport in-charge (CampusTwin) heads transport; the Librarian position heads the library.</li>
              <li>The warden named on a CampusTwin hostel is in charge of that hostel.</li>
            </ul>
          </Section>
        </div>
        {ctx.itOnly && (
          <div className="space-y-4">
            <Section title="Heads"><p className="text-[13px] leading-5 text-cx-text-2">Head roles are given by the principal, the office or the Operations Head. You give unit staff and viewer access on Units.</p></Section>
            <ItCoordinators ctx={ctx} />
            <OfficialDomains db={ctx.db} orgId={ctx.orgId} />
          </div>
        )}
        {canEdit && (
          <div className="space-y-4">
            <ItCoordinators ctx={ctx} />
            <OfficialDomains db={ctx.db} orgId={ctx.orgId} />
            <Section title="Give a head role">
              <ActionForm action={setGrant} className="space-y-3" reset>
                <div><label htmlFor="gstaff" className={labelCls}>Staff member</label>
                  <select id="gstaff" name="staff" required className={inputCls} defaultValue="">
                    <option value="" disabled>Choose</option>
                    {people.map((p) => <option key={p.id} value={p.id}>{p.full_name}{p.employee_code ? ` (${p.employee_code})` : ""}</option>)}
                  </select></div>
                <div><label htmlFor="grole" className={labelCls}>Role</label>
                  <select id="grole" name="role" required className={inputCls}>
                    {ROLES.filter((r) => r.key !== "ops_head" || canGiveTop).map((r) => <option key={r.key} value={r.key}>{r.label}: {r.note}</option>)}
                  </select></div>
                <div className="grid grid-cols-2 gap-2">
                  <div><label htmlFor="gstarts" className={labelCls}>From</label><input id="gstarts" name="starts" type="date" defaultValue={today} className={`${inputBase} w-full`} /></div>
                  <div><label htmlFor="gends" className={labelCls}>Until (optional)</label><input id="gends" name="ends" type="date" className={`${inputBase} w-full`} /></div>
                </div>
                <Submit className={`${btnPrimary} w-full`} pending="Saving">Give role</Submit>
                <p className="text-[12px] leading-5 text-cx-faint">You cannot give a role to yourself. Only the principal or the office can make someone Operations Head.</p>
              </ActionForm>
            </Section>
            {ctx.school.higherEd && (
              <Section title="Position titles">
                <p className="mb-3 text-[13px] leading-5 text-cx-text-2">Colleges and universities can give these as CampusTwin positions instead: Operations Head, Chief Warden, Hostel Warden, Mess Manager, Front Desk Officer, Facilities Manager, Stores Officer.</p>
                <ActionForm action={addTitles}><Submit className={btnGhost} pending="Adding">Add the titles to this campus</Submit></ActionForm>
              </Section>
            )}
          </div>
        )}
      </div>
    </>
  );
}
