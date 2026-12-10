import Link from "next/link";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtWhen } from "@/lib/format";
import { Section, Table, td, btnPrimary, linkCls, Status } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { installTemplates } from "../actions";

export const metadata = { title: "Email templates" };
export const dynamic = "force-dynamic";
/* eslint-disable @typescript-eslint/no-explicit-any */

export default async function Templates() {
  const ctx = await getCtx();
  const db = loose(ctx.db);
  if (!(ctx.isOwner || ctx.isDeskAdmin || ctx.it)) return <p className="text-[13.5px] text-cx-text-2">Only the account owner or a desk admin can edit email templates.</p>;
  const [{ data: defaults }, { data: mine }] = await Promise.all([
    db.rpc("mail_default_templates"),
    db.from("mail_template").select("key, subject, enabled, updated_at").eq("org_id", ctx.org.id),
  ]);
  const have = new Map<string, any>((mine ?? []).map((t: any) => [t.key, t]));
  const missing = (defaults ?? []).some((d: any) => !have.has(d.key));
  return (
    <div className="grid max-w-[900px] gap-4">
      <Section title="Email templates" desc="Every email looks the same: your name and colour at the top, the request reference, progress, a button, and the Eternity footer. You can change the words. The layout and the Eternity footer stay." flush
        right={missing ? <ActionForm action={installTemplates}><Submit className={btnPrimary} pending="Setting up">Set up templates for editing</Submit></ActionForm> : undefined}>
        <Table head={[{ label: "Email" }, { label: "Goes to" }, { label: "Subject" }, { label: "Status" }, { label: "Changed" }]}>
          {(defaults ?? []).map((d: any) => {
            const t = have.get(d.key);
            return (
              <tr key={d.key}>
                <td className={td}>{t ? <Link href={`/settings/email/templates/${d.key}`} className={linkCls}>{d.label}</Link> : d.label}</td>
                <td className={td}>{d.audience === "staff" ? "Staff" : "The person who wrote in"}</td>
                <td className={td}>{t?.subject ?? d.subject}</td>
                <td className={td}>{t ? <Status tone={t.enabled ? "ok" : "off"}>{t.enabled ? "On" : "Off"}</Status> : <Status tone="ok">Standard wording</Status>}</td>
                <td className={td}>{t ? fmtWhen(t.updated_at) : ""}</td>
              </tr>
            );
          })}
        </Table>
      </Section>
      <p className="text-[12.5px] text-cx-muted">Confidential requests never carry case details by email: they always use the formal notice, which shows only the reference and a link.</p>
    </div>
  );
}
