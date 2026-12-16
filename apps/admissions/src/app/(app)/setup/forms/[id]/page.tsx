import Link from "next/link";
import { notFound } from "next/navigation";
import { requireHead } from "@/lib/context";
import { loose } from "@/lib/loose";
import { programmesOf } from "@/lib/data";
import { PageHeader, Section, btnGhost } from "@/components/ui";
import { FormEditor, type FormRow } from "../form-editor";

export const metadata = { title: "Application form" };
export const dynamic = "force-dynamic";

export default async function EditForm({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireHead();
  const { id } = await params;
  if (!/^\d{1,18}$/.test(id)) notFound();
  const [{ data }, programmes] = await Promise.all([
    loose(ctx.db).from("form").select("id, name, programme_ids, instructions, fields, documents, fee, opens_on, closes_on, is_open").eq("org_id", ctx.org.id).eq("id", Number(id)).maybeSingle(),
    programmesOf(ctx),
  ]);
  const f = data as FormRow | null;
  if (!f) notFound();
  return (
    <div className="max-w-[1040px]">
      <PageHeader title={f.name} sub="Changes show on the portal at once. Applications already sent keep their answers."><Link href="/setup/forms" className={btnGhost}>All forms</Link></PageHeader>
      <Section><FormEditor f={f} programmes={programmes} /></Section>
    </div>
  );
}
