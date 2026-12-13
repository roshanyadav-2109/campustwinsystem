import Link from "@/components/ui/hover-link";
import { redirect } from "next/navigation";
import { can, getConsoleUser } from "@/lib/support";
import * as S from "@/lib/sales";
import { ZoneHeader } from "@/components/console/table";
import { Section } from "@/components/console/ui";
import { ApprovalButtons } from "@/components/console/sales-forms";

export default async function ApprovalsPage() {
  const u = await getConsoleUser();
  if (!u || !can(u, "sales.approve")) redirect("/console/sales");
  const r = await S.approvalList(u.email);
  const rows = r.rows ?? [];
  const pending = rows.filter((a) => a.status === "pending");
  return (
    <div className="space-y-4">
      <ZoneHeader title="Approvals" sub="Discounts above a CSM's limit wait here for an owner." />
      <Section title="Waiting" desc={String(pending.length)} flush>
        {pending.length === 0 ? <p className="px-5 py-5 text-[13px] text-cx-muted">Nothing is waiting.</p> : (
          <ul className="divide-y divide-cx-line">{pending.map((a) => (
            <li key={a.id} className="space-y-2 px-5 py-4 text-[13.5px]">
              <p className="text-cx-text"><Link href={`/console/sales/quotes/${a.quote_id}`} className="font-medium text-cx-link hover:underline">{a.number} v{a.revision}</Link>, {a.institution}</p>
              <p className="text-cx-text-2">{a.discount_pct}% discount (limit {a.limit_pct}%), asked by {a.requested_by}. Reason: {a.reason}. Quote total {S.inr(a.total)}{a.margin_pct != null ? `, margin ${a.margin_pct}%` : ""}.</p>
              <ApprovalButtons id={a.id} />
            </li>))}</ul>)}
      </Section>
      <Section title="Decided" flush>
        <ul className="divide-y divide-cx-line">{rows.filter((a) => a.status !== "pending").map((a) => (
          <li key={a.id} className="px-5 py-2.5 text-[13.5px] text-cx-text-2"><Link href={`/console/sales/quotes/${a.quote_id}`} className="text-cx-link hover:underline">{a.number} v{a.revision}</Link>: {a.discount_pct}% {a.status} by {a.decided_by}{a.decision_note ? `, ${a.decision_note}` : ""}</li>))}</ul>
      </Section>
    </div>
  );
}
