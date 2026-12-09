import Link from "next/link";
import { requireStaff } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtDate } from "@/lib/format";
import { Section, Empty, Table, td, Status, inputBase, btnGhost } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { decideOptOut } from "../actions";

export const metadata = { title: "Opt-out requests" };
export const dynamic = "force-dynamic";

type Rq = { id: number; kind: string; reason: string; status: string; decision_note: string | null; created_at: string; decided_at: string | null;
  student: { full_name: string; roll_number: string; programme: string | null } | null };

// Students ask to opt out of placements (or back in). A coordinator in scope or the TPO head decides; approval changes the
// student's status with the reason, and the report setting decides whether opted-out students leave the placement % denominator.
export default async function OptOuts({ searchParams }: { searchParams: Promise<{ all?: string }> }) {
  const sp = await searchParams;
  const { db, org, readOnly } = await requireStaff();
  let q = loose(db).from("opt_out_request").select("id, kind, reason, status, decision_note, created_at, decided_at, student:student(full_name, roll_number, programme)")
    .eq("org_id", org.id).order("created_at", { ascending: false }).limit(200);
  if (!sp.all) q = q.eq("status", "pending");
  const { data } = await q;
  const rows = (data ?? []) as Rq[];
  return (
    <Section title={sp.all ? "All requests" : "Waiting for a decision"} flush
      right={<Link className={btnGhost} href={sp.all ? "/office/policy/opt-outs" : "/office/policy/opt-outs?all=1"}>{sp.all ? "Waiting only" : "Show all"}</Link>}>
      {rows.length ? (
        <Table head={[{ label: "Student" }, { label: "Asks to" }, { label: "Reason" }, { label: "Asked on" }, { label: "Decision" }]}>
          {rows.map((r) => (
            <tr key={r.id}>
              <td className={td}>{r.student?.full_name} <span className="text-cx-faint">{r.student?.roll_number} {r.student?.programme}</span></td>
              <td className={td}>{r.kind === "opt_in" ? "Come back into placements" : "Opt out of placements"}</td>
              <td className={td}>{r.reason}</td>
              <td className={td}>{fmtDate(r.created_at.slice(0, 10))}</td>
              <td className={td}>
                {r.status === "pending" && !readOnly ? (
                  <ActionForm action={decideOptOut} className="flex flex-wrap items-center gap-2">
                    <input type="hidden" name="id" value={r.id} />
                    <label className="sr-only" htmlFor={`n${r.id}`}>Note</label>
                    <input id={`n${r.id}`} name="note" placeholder="Note (optional)" maxLength={500} className={`${inputBase} w-44`} />
                    <label className="text-[12.5px] text-cx-muted" htmlFor={`d${r.id}`}>Decision</label>
                    <select id={`d${r.id}`} name="decision" defaultValue="" required className={inputBase}><option value="" disabled>Decide</option><option value="approve">Approve</option><option value="reject">Turn down</option></select>
                    <Submit className={btnGhost}>Save</Submit>
                  </ActionForm>
                ) : (
                  <Status tone={r.status === "approved" ? "ok" : r.status === "pending" ? "warn" : "off"}>{r.status === "approved" ? "Approved" : r.status === "rejected" ? "Turned down" : r.status === "withdrawn" ? "Withdrawn" : "Waiting"}</Status>
                )}
                {r.decision_note && <span className="ml-2 text-[12.5px] text-cx-muted">{r.decision_note}</span>}
              </td>
            </tr>
          ))}
        </Table>
      ) : <Empty>{sp.all ? "No requests yet." : "Nothing waiting."}</Empty>}
    </Section>
  );
}
