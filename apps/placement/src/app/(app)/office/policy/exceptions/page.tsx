import { requireStaff } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtDate, todayIST } from "@/lib/format";
import { Section, Empty, Table, td, Status, inputCls, labelCls, btnPrimary, btnQuiet } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { grantException, revokeException } from "../actions";

export const metadata = { title: "Policy exceptions" };
export const dynamic = "force-dynamic";

type Ex = { id: number; student_id: number; kind: string; extra_offers: number; reason: string; expires_on: string | null; revoked_at: string | null; created_at: string;
  student: { full_name: string; roll_number: string } | null };

// TPO head overrides for one student (extra offer or bypass), each with a reason. Kept in the audit trail; ended, never deleted.
export default async function Exceptions() {
  const { db, org, isHead, readOnly } = await requireStaff();
  const { data } = await loose(db).from("policy_exception")
    .select("id, student_id, kind, extra_offers, reason, expires_on, revoked_at, created_at, student:student(full_name, roll_number)")
    .eq("org_id", org.id).order("created_at", { ascending: false }).limit(200);
  const rows = (data ?? []) as Ex[];
  const today = todayIST();
  return (
    <div className="space-y-4">
      {isHead && !readOnly && (
        <Section title="Record an exception" desc="Use sparingly: the reason is kept in the audit trail and shown here.">
          <ActionForm action={grantException} reset className="grid gap-3 md:grid-cols-6">
            <div><label className={labelCls} htmlFor="er">Roll number</label><input id="er" name="roll" required maxLength={40} className={inputCls} /></div>
            <div><label className={labelCls} htmlFor="ek">Kind</label><select id="ek" name="kind" className={inputCls}><option value="extra_offer">Extra offer(s)</option><option value="bypass">Skip the policy</option></select></div>
            <div><label className={labelCls} htmlFor="ee">Extra offers</label><input id="ee" name="extra" inputMode="numeric" defaultValue={1} className={inputCls} /></div>
            <div><label className={labelCls} htmlFor="ex">Ends on (optional)</label><input id="ex" name="expires" type="date" className={inputCls} /></div>
            <div className="md:col-span-2"><label className={labelCls} htmlFor="ere">Reason</label><input id="ere" name="reason" required minLength={3} maxLength={500} className={inputCls} /></div>
            <div><Submit className={btnPrimary}>Record</Submit></div>
          </ActionForm>
        </Section>
      )}
      <Section title="Exceptions" flush>
        {rows.length ? (
          <Table head={[{ label: "Student" }, { label: "Exception" }, { label: "Reason" }, { label: "Recorded" }, { label: "State" }, { label: "Action" }]}>
            {rows.map((x) => {
              const live = !x.revoked_at && (!x.expires_on || x.expires_on >= today);
              return (
                <tr key={x.id}>
                  <td className={td}>{x.student?.full_name} <span className="text-cx-faint">{x.student?.roll_number}</span></td>
                  <td className={td}>{x.kind === "bypass" ? "Skip the policy" : `${x.extra_offers} extra offer${x.extra_offers === 1 ? "" : "s"}`}{x.expires_on ? `, until ${fmtDate(x.expires_on)}` : ""}</td>
                  <td className={td}>{x.reason}</td>
                  <td className={td}>{fmtDate(x.created_at.slice(0, 10))}</td>
                  <td className={td}><Status tone={live ? "ok" : "off"}>{live ? "In force" : "Ended"}</Status></td>
                  <td className={td}>{isHead && !readOnly && !x.revoked_at && <ActionForm action={revokeException}><input type="hidden" name="id" value={x.id} /><Submit className={btnQuiet}>End</Submit></ActionForm>}</td>
                </tr>
              );
            })}
          </Table>
        ) : <Empty>No exceptions recorded.</Empty>}
      </Section>
    </div>
  );
}
