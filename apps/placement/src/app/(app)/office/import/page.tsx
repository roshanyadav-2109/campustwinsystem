import Link from "next/link";
import { requireStaff } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtWhen } from "@/lib/format";
import { PageHeader, Section, linkCls } from "@/components/ui";
import { StudentImport } from "@/components/import/list-import";
import { ReceivedButton } from "@/components/import/received-button";

export const metadata = { title: "Import students" };

export default async function ImportPage() {
  const c = await requireStaff();
  const L = loose(c.db);
  const [{ data: map }, { data: files }] = await Promise.all([
    L.from("import_map").select("heading, target").eq("org_id", c.org.id).eq("kind", "students"),
    L.from("kept_file").select("id, file_name, created_at").eq("org_id", c.org.id).eq("kind", "students").order("id", { ascending: false }).limit(10),
  ]);
  const remembered = Object.fromEntries(((map ?? []) as { heading: string; target: string }[]).map((m) => [m.heading, m.target]));
  const earlier = (files ?? []) as { id: number; file_name: string | null; created_at: string }[];
  return (
    <div className="space-y-4">
      <PageHeader title="Import students" sub="From a spreadsheet of the institution's records"><Link href="/office/students" className={linkCls}>Students</Link></PageHeader>
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
        <Section title="Your list"><StudentImport remembered={remembered} /></Section>
        <Section title="How it works">
          <ul className="list-disc space-y-1.5 pl-5 text-[13.5px] leading-6 text-cx-text-2">
            <li>Any headings work. Roll number and name are required.</li>
            <li>A column we have no field for is kept on the student&apos;s record.</li>
            <li>Up to 5,000 rows. Preview first: nothing is saved.</li>
            <li>Students already listed (same roll number) are updated, never duplicated. A value a student corrected through an approved request is kept.</li>
            <li>Imported marks count as verified. Dates as YYYY-MM-DD or DD/MM/YYYY.</li>
            <li>A coordinator with a scope can import only students of their programmes or campuses.</li>
            <li>Rows with problems are reported by row number; the rest still import.</li>
          </ul>
          <p className="mt-3"><a href="/api/import/template" className={linkCls}>Download a template</a></p>
        </Section>
      </div>
      {earlier.length > 0 && (
        <Section title="Files brought in" flush>
          <ul className="divide-y divide-cx-line">
            {earlier.map((f) => (
              <li key={f.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-2.5 text-[13.5px]">
                <span className="min-w-0 truncate text-cx-text">{f.file_name ?? "File"} <span className="ml-2 text-cx-muted">{fmtWhen(f.created_at)}</span></span>
                <span className="flex gap-2"><ReceivedButton file={f.id} /><ReceivedButton file={f.id} notes /></span>
              </li>
            ))}
          </ul>
        </Section>
      )}
    </div>
  );
}
