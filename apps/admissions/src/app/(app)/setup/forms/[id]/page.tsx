import { notFound } from "next/navigation";
import { requireHead } from "@/lib/context";
import { loose } from "@/lib/loose";
import { programmesOf } from "@/lib/data";
import { PageHeader, Chip } from "@/components/ui";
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
    <div>
      <PageHeader title={f.name} back={{ href: "/setup/forms", label: "All forms" }}><Chip tone={f.is_open ? "ok" : "off"}>{f.is_open ? "Open" : "Closed"}</Chip></PageHeader>
      <FormEditor f={f} programmes={programmes} page />
    </div>
  );
}
