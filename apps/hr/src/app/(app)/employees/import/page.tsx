import Link from "next/link";
import { requireEditor } from "@/lib/editor";
import { fmtDate } from "@/lib/format";
import { PageHeader, Section, Table, td, Empty, btnGhost } from "@/components/ui";
import { ImportClient } from "@/components/people/import-client";

export const metadata = { title: "Add staff from Excel" };

export default async function ImportPage() {
  const { db, org } = await requireEditor();
  const { data: jobs } = await db.from("import_job")
    .select("id, file_name, total_rows, imported, failed, created_at")
    .eq("org_id", org.id).order("id", { ascending: false }).limit(8);

  return (
    <div>
      <PageHeader title="Add staff from Excel" sub="From an Excel or CSV file, with a check before anything is saved">
        <Link href="/employees" className={btnGhost}>Staff list</Link>
      </PageHeader>
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
        <ImportClient />
        <Section title="Files imported before" flush>
          {jobs?.length ? (
            <Table head={[{ label: "File" }, { label: "Added", right: true }, { label: "Not added", right: true }]}>
              {jobs.map((j) => (
                <tr key={j.id}>
                  <td className={td}><span className="text-cx-text">{j.file_name || "File"}</span><div className="text-[12.5px] text-cx-muted">{fmtDate(j.created_at.slice(0, 10))}</div></td>
                  <td className={`${td} text-right tabular-nums`}>{j.imported}</td>
                  <td className={`${td} text-right tabular-nums`}>{j.failed}</td>
                </tr>
              ))}
            </Table>
          ) : <Empty>No file imported yet.</Empty>}
        </Section>
      </div>
    </div>
  );
}
