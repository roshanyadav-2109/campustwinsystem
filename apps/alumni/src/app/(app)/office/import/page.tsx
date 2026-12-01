import Link from "next/link";
import { requireAdmin } from "@/lib/context";
import { PageHeader, Section, linkCls } from "@/components/ui";
import { ImportForm } from "./import-form";

export const metadata = { title: "Import alumni" };

export default async function ImportPage() {
  await requireAdmin();
  return (
    <div>
      <PageHeader title="Import alumni" sub="From a spreadsheet, or graduates from another product"><Link href="/office/alumni" className={linkCls}>Alumni records</Link></PageHeader>
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
        <Section title="Your list"><ImportForm /></Section>
        <Section title="How it works">
          <ul className="list-disc space-y-1.5 pl-5 text-[13.5px] leading-6 text-cx-text-2">
            <li>Columns: Name, Email, Batch, Course, Roll number, Company, Job title, City, Country, Phone, Campus. Only Name is required.</li>
            <li>Up to 5,000 rows; the database takes them 500 at a time. Preview first: nothing is saved.</li>
            <li>People already listed (same email, or same roll number and batch) are matched, never duplicated; only blank fields are filled.</li>
            <li>Someone who asked to join and is on your list is verified as an institution record.</li>
            <li>Rows with problems are reported by row number; the rest still import.</li>
          </ul>
          <p className="mt-3"><a href="/api/import/template" className={linkCls}>Download a template</a></p>
        </Section>
      </div>
    </div>
  );
}
