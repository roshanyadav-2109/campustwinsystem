import { requireConfig } from "@/lib/context";
import { loose } from "@/lib/loose";
import { EMAIL_OFF_NOTE } from "@/lib/notify";
import { PageHeader, Section, inputCls, labelCls, btnPrimary } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { saveMailSetting } from "./actions";

export const metadata = { title: "Email" };
export const dynamic = "force-dynamic";

// The placement cell's email sender (0978): for the TPO head and the IT coordinator.
export default async function Email() {
  const ctx = await requireConfig();
  const { data } = await loose(ctx.db).from("mail_setting").select("from_name, reply_to").eq("org_id", ctx.org.id).maybeSingle();
  return (
    <div className="max-w-[640px] space-y-4">
      <PageHeader title="Email" sub={ctx.org.name} />
      <Section title="Sender" desc={EMAIL_OFF_NOTE}>
        <ActionForm action={saveMailSetting} className="space-y-3">
          <div><label htmlFor="mf" className={labelCls}>Sender name</label><input id="mf" name="from" maxLength={120} defaultValue={data?.from_name ?? ""} className={inputCls} /></div>
          <div><label htmlFor="mr" className={labelCls}>Reply-to address</label><input id="mr" name="reply" type="email" defaultValue={data?.reply_to ?? ""} className={inputCls} /></div>
          <Submit className={btnPrimary} pending="Saving">Save</Submit>
        </ActionForm>
      </Section>
    </div>
  );
}
