import Link from "next/link";
import { requireBooks } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtDate } from "@/lib/format";
import { PageHeader, Section, Empty, Table, td, linkCls, btnGhost } from "@/components/ui";
import { VoucherUpload } from "./vch-client";

export const metadata = { title: "Import vouchers" };
type B = { id: number; file_name: string | null; status: string; created_at: string; source_format: string | null; counts: Record<string, number> };

export default async function ImportVouchers() {
  const { db, org, canWrite } = await requireBooks();
  const l = loose(db);
  const [{ data: batches }, { data: accs }] = await Promise.all([
    l.from("import_batch").select("id, file_name, status, created_at, source_format, counts").eq("org_id", org.id).eq("kind", "csv_vouchers").order("id", { ascending: false }).limit(25),
    l.from("account").select("id, code, name, root_type").eq("org_id", org.id).eq("active", true).eq("is_group", false).order("code").limit(1500),
  ]);
  const list = (batches ?? []) as B[];
  const { data: maps } = await l.from("import_map").select("kind, heading, target").eq("org_id", org.id).like("kind", "vouchers:%").limit(2000);
  const remembered: Record<string, Record<string, string>> = {};
  for (const m of (maps ?? []) as { kind: string; heading: string; target: string }[]) (remembered[m.kind.slice(9)] ??= {})[m.heading] = m.target;
  return (
    <div className="space-y-4">
      <PageHeader title="Import vouchers" sub="Day books and registers from Busy, Marg or Zoho Books, or our template. Checked first; nothing is posted until you confirm.">
        <Link href="/import" className={btnGhost}>All imports</Link>
      </PageHeader>
      {canWrite ? <VoucherUpload accounts={(accs ?? []) as { id: number; code: string; name: string; root_type: string }[]} remembered={remembered} />
        : <p className="text-[13.5px] text-cx-muted">Only an accountant or the finance head can import.</p>}
      <Section flush title="Earlier voucher imports">
        {list.length ? (
          <Table head={[{ label: "When" }, { label: "From" }, { label: "File" }, { label: "Vouchers", right: true }, { label: "Status" }]}>
            {list.map((b) => <tr key={b.id}><td className={td}><Link href={`/import/vouchers/${b.id}`} className={linkCls}>{fmtDate(b.created_at.slice(0, 10))}</Link></td><td className={td}>{b.source_format}</td><td className={td}>{b.file_name}</td>
              <td className={`${td} text-right tabular-nums`}>{b.counts?.vouchers ?? 0}</td><td className={td}>{b.status === "staged" ? "Waiting for your confirmation" : b.status === "committed" ? "Imported" : "Cancelled"}</td></tr>)}
          </Table>
        ) : <Empty>No voucher files imported yet.</Empty>}
      </Section>
    </div>
  );
}
