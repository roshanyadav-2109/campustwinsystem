import Link from "next/link";
import { requireStaff } from "@/lib/context";
import { PageHeader, Section, linkCls } from "@/components/ui";
import { ImportForm } from "./import-form";

export const metadata = { title: "Import students" };

export default async function ImportPage() {
  await requireStaff();
  return (
    <div>
      <PageHeader title="Import students" sub="From a spreadsheet of the institution's records"><Link href="/office/students" className={linkCls}>Students</Link></PageHeader>
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
        <Section title="Your list"><ImportForm /></Section>
        <Section title="How it works">
          <ul className="list-disc space-y-1.5 pl-5 text-[13.5px] leading-6 text-cx-text-2">
            <li>Columns: Roll number, Name, Email, Phone, Date of birth, Gender, Campus, Department, Programme, Branch, Batch, 10th %, 12th %, Diploma %, Graduation %, CGPA, Active backlogs, Backlog history, Gap months. Roll number and Name are required.</li>
            <li>Up to 5,000 rows; the database takes them 500 at a time. Preview first: nothing is saved.</li>
            <li>Students already listed (same roll number) are updated, never duplicated. A value a student corrected through an approved request is kept.</li>
            <li>Imported marks count as verified. Dates as YYYY-MM-DD or DD/MM/YYYY.</li>
            <li>A coordinator with a scope can import only students of their programmes or campuses.</li>
            <li>Rows with problems are reported by row number; the rest still import.</li>
          </ul>
          <p className="mt-3"><a href="/api/import/template" className={linkCls}>Download a template</a></p>
        </Section>
      </div>
    </div>
  );
}
