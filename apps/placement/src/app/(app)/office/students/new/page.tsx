import Link from "next/link";
import { requireStaff } from "@/lib/context";
import { PageHeader, Section, linkCls } from "@/components/ui";
import { StudentForm } from "@/components/student-form";
import { saveStudent } from "../actions";

export const metadata = { title: "Add a student" };

export default async function NewStudent() {
  const ctx = await requireStaff();
  return (
    <div>
      <PageHeader title="Add a student" sub="The record the placement office keeps: marks here are treated as verified."><Link href="/office/students" className={linkCls}>Students</Link></PageHeader>
      <Section><StudentForm campuses={ctx.campuses} departments={ctx.departments} action={saveStudent} /></Section>
    </div>
  );
}
