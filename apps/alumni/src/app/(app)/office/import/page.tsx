import Link from "next/link";
import { requireAdmin } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtDate } from "@/lib/format";
import { PageHeader, Section, linkCls } from "@/components/ui";
import { ListImport } from "@/components/import/list-import";
import { ReceivedButton } from "@/components/import/received-button";

export const metadata = { title: "Import alumni" };

export default async function ImportPage() {
  const { db, org } = await requireAdmin();
  const [{ data: map }, { data: files }] = await Promise.all([
    loose(db).from("import_map").select("heading, target").eq("org_id", org.id),
    loose(db).from("kept_file").select("id, file_name, created_at").eq("org_id", org.id).order("id", { ascending: false }).limit(10),
  ]);
  const remembered = Object.fromEntries(((map ?? []) as { heading: string; target: string }[]).map((m) => [m.heading, m.target]));
  const earlier = (files ?? []) as { id: number; file_name: string | null; created_at: string }[];
  return (
    <div className="space-y-4">
      <PageHeader title="Import alumni" sub="From a spreadsheet or another software"><Link href="/office/alumni" className={linkCls}>Alumni records</Link></PageHeader>
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
        <Section title="Your list"><ListImport remembered={remembered} one="person" many="people" /></Section>
        <Section title="Before you start">
          <ul className="list-disc space-y-1.5 pl-5 text-[13.5px] leading-6 text-cx-text-2">
            <li>Any headings work. Only a name is needed; up to 5,000 rows.</li>
            <li>A column we have no field for is kept on the person&apos;s record.</li>
            <li>People already listed (same email, or same roll number and batch) are matched, not duplicated. Only blank fields are filled.</li>
            <li>Someone who asked to join and is on your list is verified.</li>
          </ul>
          <p className="mt-3"><a href="/api/import/template" className={linkCls}>Download a template</a></p>
        </Section>
      </div>
      {earlier.length > 0 && (
        <Section title="Files brought in" flush>
          <ul className="divide-y divide-cx-line">
            {earlier.map((f) => (
              <li key={f.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-2.5 text-[13.5px]">
                <span className="min-w-0 truncate text-cx-text">{f.file_name ?? "File"} <span className="ml-2 text-cx-muted">{fmtDate(f.created_at.slice(0, 10))}</span></span>
                <span className="flex gap-2"><ReceivedButton file={f.id} /><ReceivedButton file={f.id} notes /></span>
              </li>
            ))}
          </ul>
        </Section>
      )}
    </div>
  );
}
