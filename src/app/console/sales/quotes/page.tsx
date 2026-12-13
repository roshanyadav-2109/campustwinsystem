import Link from "@/components/ui/hover-link";
import { redirect } from "next/navigation";
import { getConsoleUser } from "@/lib/support";
import * as S from "@/lib/sales";
import { ZoneHeader, ConsoleTable } from "@/components/console/table";

export default async function QuotesPage() {
  const u = await getConsoleUser();
  if (!u) redirect("/console");
  const r = await S.quoteList(u.email);
  const rows = (r.rows ?? []).filter((q) => q.latest);
  return (
    <div>
      <ZoneHeader title="Quotes" sub="The latest revision of each quote." />
      <ConsoleTable rows={rows} rowKey={(q) => q.id} empty="No quotes yet. Make one from a lead."
        columns={[
          { key: "n", label: "Quote", render: (q) => <Link href={`/console/sales/quotes/${q.id}`} className="font-medium text-cx-link hover:underline">{q.number} v{q.revision}</Link> },
          { key: "i", label: "Institution", render: (q) => <Link href={`/console/sales/leads/${q.lead_id}`} className="hover:underline">{q.institution}</Link> },
          { key: "s", label: "Status", render: (q) => S.QSTATUS[q.status] },
          { key: "t", label: "Total with GST", align: "right", render: (q) => S.inr(q.total) },
          { key: "v", label: "Valid until", render: (q) => S.dmy(q.valid_until) },
          { key: "c", label: "Rate card", render: (q) => `Version ${q.card_version}` },
        ]} />
    </div>
  );
}
