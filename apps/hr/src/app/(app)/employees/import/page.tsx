import Link from "next/link";
import { requireEditor } from "@/lib/editor";
import { fmtDate } from "@/lib/format";
import { PageHeader, Section, Table, td, Empty, btnGhost } from "@/components/ui";
import { ImportClient } from "@/components/people/import-client";
import { ReceivedButton } from "@/components/import/received-button";
import { loose } from "@/lib/loose";

export const metadata = { title: "Add staff from Excel" };

export default async function ImportPage() {
  const { db, org } = await requireEditor();
  const [{ data: list }, { data: maps }] = await Promise.all([
    loose(db).from("import_job").select("id, file_name, total_rows, imported, failed, created_at, kind").eq("org_id", org.id).order("id", { ascending: false }).limit(8),
    loose(db).from("import_map").select("heading, target").eq("org_id", org.id).eq("kind", "employees").limit(1000),
  ]);
  const jobs = (list ?? []) as { id: number; file_name: string | null; imported: number; failed: number; created_at: string; kind: string | null }[];
  const remembered = Object.fromEntries(((maps ?? []) as { heading: string; target: string }[]).map((m) => [m.heading, m.target]));

  return (
    <div>
      <PageHeader title="Add staff from Excel" sub="From an Excel or CSV file, with a check before anything is saved">
        <Link href="/employees" className={btnGhost}>Staff list</Link>
      </PageHeader>
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
        <ImportClient remembered={remembered} />
        <Section title="Files imported before" flush>
          {jobs.length ? (
            <Table head={[{ label: "File" }, { label: "Added", right: true }, { label: "Not added", right: true }]}>
              {jobs.map((j) => (
                <tr key={j.id}>
                  <td className={td}><span className="text-cx-text">{j.file_name || "File"}</span><div className="text-[12.5px] text-cx-muted">{fmtDate(j.created_at.slice(0, 10))}</div>{j.kind && <ReceivedButton job={j.id} />}</td>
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
