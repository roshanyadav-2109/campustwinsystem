import Link from "next/link";
import { requireBooks } from "@/lib/context";
import { loose } from "@/lib/loose";
import { todayIST, fyOf, fmtDate } from "@/lib/format";
import { PageHeader, Section, Empty, Table, td, linkCls, btnGhost } from "@/components/ui";
import { TallyUpload, CsvUpload } from "./import-client";

export const metadata = { title: "Import from Tally or Excel" };
type B = { id: number; kind: string; file_name: string | null; status: string; created_at: string; counts: Record<string, number> };
const KIND: Record<string, string> = { tally: "Tally XML", csv_chart: "Chart of accounts", csv_parties: "Customers and vendors", csv_opening: "Opening balances", csv_vouchers: "Vouchers (Busy, Marg, Zoho, template)" };

export default async function ImportPage() {
  const { db, org, canWrite, hasAny } = await requireBooks();
  const { data } = await loose(db).from("import_batch").select("id, kind, file_name, status, created_at, counts").eq("org_id", org.id).order("id", { ascending: false }).limit(25);
  const list = (data ?? []) as B[];
  const { data: maps } = await loose(db).from("import_map").select("kind, heading, target").eq("org_id", org.id).in("kind", ["chart", "parties", "opening"]).limit(2000);
  const remembered = { chart: {} as Record<string, string>, parties: {} as Record<string, string>, opening: {} as Record<string, string> };
  for (const m of (maps ?? []) as { kind: keyof typeof remembered; heading: string; target: string }[]) remembered[m.kind][m.heading] = m.target;
  return (
    <div className="space-y-4">
      <PageHeader title="Bring in from Tally or Excel" sub="Bring in books from Tally, or lists from a spreadsheet. Everything is checked first; you confirm before anything is posted.">
        {hasAny(["owner", "finance_head"]) && <Link href="/fees/gateways/import" className={btnGhost}>Import past payments from a gateway</Link>}
        <Link href="/import/vouchers" className={btnGhost}>Import vouchers from Busy, Marg or Zoho</Link>
      </PageHeader>
      {canWrite ? (
        <div className="grid items-start gap-4 lg:grid-cols-2"><TallyUpload /><CsvUpload defaultFy={fyOf(todayIST()).label} remembered={remembered} /></div>
      ) : <p className="text-[13.5px] text-cx-muted">Only an accountant or the finance head can import.</p>}
      <Section flush title="Brought in earlier">
        {list.length ? (
          <Table head={[{ label: "When" }, { label: "Kind" }, { label: "File" }, { label: "Status" }]}>
            {list.map((b) => <tr key={b.id}><td className={td}><Link href={b.kind === "csv_vouchers" ? `/import/vouchers/${b.id}` : `/import/${b.id}`} className={linkCls}>{fmtDate(b.created_at.slice(0, 10))}</Link></td><td className={td}>{KIND[b.kind] ?? b.kind}</td><td className={td}>{b.file_name}</td><td className={td}>{b.status === "staged" ? "Waiting for your confirmation" : b.status === "committed" ? "Imported" : "Cancelled"}</td></tr>)}
          </Table>
        ) : <Empty>Nothing imported yet.</Empty>}
      </Section>
    </div>
  );
}
