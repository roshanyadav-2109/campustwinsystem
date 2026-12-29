import { redirect } from "next/navigation";
import { requireBooks } from "@/lib/context";
import { taxProfile, einvoice } from "@/lib/tax";
import { amt } from "@/lib/format";
import { PageHeader, Section, labelCls, inputCls, btnPrimary, btnGhost } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { saveTaxProfile, setupAction } from "@/app/(app)/tax-actions";

export const metadata = { title: "GST settings" };

export default async function Page() {
  const ctx = await requireBooks();
  if (!ctx.hasAny(["owner", "finance_head"])) redirect("/gst");   // tax settings are for the owner and Finance Heads
  const [p, ein] = await Promise.all([taxProfile(ctx), einvoice(ctx)]);
  const admin = ctx.isAdmin;
  return (
    <div className="space-y-6">
      <PageHeader title="GST settings" sub="How your institution is registered and what happens to GST on purchases." />
      <Section title="Tax setup" desc="Adds the TDS others cut from you, GST-not-claimed and interest accounts to your chart, and a starter list of items. Safe to run again.">
        {admin ? <ActionForm action={setupAction}><Submit className={btnGhost}>{p ? "Run the setup again" : "Set up tax"}</Submit></ActionForm> : <p className="text-[13.5px] text-cx-text-2">A finance head runs this.</p>}
      </Section>
      <Section title="Registration">
        <ActionForm action={saveTaxProfile} className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="gst_type" className={labelCls}>Registration</label>
            <select id="gst_type" name="gst_type" defaultValue={String(p?.gst_type ?? "regular")} disabled={!admin} className={inputCls}>
              <option value="regular">Regular</option><option value="composition">Composition</option><option value="unregistered">Not registered</option>
            </select>
          </div>
          <div>
            <label htmlFor="itc_default" className={labelCls}>Input tax credit on purchases</label>
            <select id="itc_default" name="itc_default" defaultValue={String(p?.itc_default ?? "ineligible")} disabled={!admin} className={inputCls}>
              <option value="ineligible">Not claimed: our supplies are exempt (the tax is a cost)</option><option value="eligible">Claimed</option>
            </select>
          </div>
          <div>
            <label htmlFor="highest_turnover" className={labelCls}>Highest yearly turnover since 2017-18 (₹)</label>
            <input id="highest_turnover" name="highest_turnover" inputMode="decimal" defaultValue={p?.highest_turnover != null ? String(p.highest_turnover) : ""} disabled={!admin} className={`${inputCls} tabular-nums`} />
          </div>
          <div>
            <label htmlFor="prev_fy_turnover" className={labelCls}>Turnover of the last financial year (₹)</label>
            <input id="prev_fy_turnover" name="prev_fy_turnover" inputMode="decimal" defaultValue={p?.prev_fy_turnover != null ? String(p.prev_fy_turnover) : ""} disabled={!admin} className={`${inputCls} tabular-nums`} />
          </div>
          {admin && <div className="sm:col-span-2"><Submit className={btnPrimary}>Save</Submit></div>}
        </ActionForm>
      </Section>
      <Section title="E-invoice">
        <p className="text-[13.5px] text-cx-text-2">
          {ein?.threshold ? `E-invoicing is required when turnover in any year since 2017-18 was above ₹${amt(ein.threshold)} (Notification 10/2023-Central Tax). ` : ""}
          {ein?.required ? "Your turnover is above the limit: get an invoice reference number for invoices to registered businesses and exports from your own e-invoice provider, then add it to the invoice. " : "Your turnover is below the limit, or not entered yet. "}
          Eternity does not connect to the government portal.
        </p>
      </Section>
    </div>
  );
}
