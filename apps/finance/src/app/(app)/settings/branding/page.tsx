import { requireOwnerOrHead } from "@/lib/context";
import { loose } from "@/lib/loose";
import { Section, inputCls, labelCls, btnPrimary } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { saveBranding } from "./actions";

export const metadata = { title: "Name on screen" };
export const dynamic = "force-dynamic";

export default async function Branding() {
  const ctx = await requireOwnerOrHead();
  const { data: s } = await loose(ctx.db).from("settings").select("brand_name, legal_name, sub_address, org_kind").eq("org_id", ctx.org.id).maybeSingle();
  const canEdit = ctx.isOwner || ctx.isHead;
  return (
    <div className="grid max-w-[760px] gap-4">
      <Section title="Name" desc="The name shown at the top of every page for everyone in your organisation. The legal name on invoices is under Name and GST details.">
        {canEdit ? (
          <ActionForm action={saveBranding} className="space-y-4">
            <div>
              <label htmlFor="brand_name" className={labelCls}>Name to show</label>
              <input id="brand_name" name="brand_name" required maxLength={120} defaultValue={s?.brand_name ?? s?.legal_name ?? ctx.org.name} className={inputCls} />
            </div>
            <Submit className={btnPrimary} pending="Saving">Save</Submit>
          </ActionForm>
        ) : <p className="text-[13.5px] text-cx-text-2">Only the account owner or a Finance Head can change this.</p>}
      </Section>
    </div>
  );
}
