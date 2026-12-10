import Link from "next/link";
import { notFound } from "next/navigation";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { linkCls } from "@/components/ui";
import { TemplateEditor } from "./editor";

export const metadata = { title: "Edit email template" };
export const dynamic = "force-dynamic";
/* eslint-disable @typescript-eslint/no-explicit-any */

export default async function EditTemplate({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  const ctx = await getCtx();
  if (!(ctx.isOwner || ctx.isDeskAdmin || ctx.it)) notFound();
  const db = loose(ctx.db);
  const [{ data: defaults }, { data: t }] = await Promise.all([
    db.rpc("mail_default_templates"),
    db.from("mail_template").select("key, subject, heading, body, button_label, show_timeline, enabled").eq("org_id", ctx.org.id).eq("key", key).maybeSingle(),
  ]);
  const d = (defaults ?? []).find((x: any) => x.key === key);
  if (!d) notFound();
  const row = t ?? { key, subject: d.subject, heading: d.heading, body: d.body, button_label: d.button_label, show_timeline: d.show_timeline, enabled: true };
  return (
    <div>
      <p className="mb-3 text-[13px]"><Link href="/settings/email/templates" className={linkCls}>All email templates</Link></p>
      <h2 className="mb-3 text-[18px] font-semibold text-cx-text">{d.label}</h2>
      <TemplateEditor t={row} label={d.label} />
    </div>
  );
}
