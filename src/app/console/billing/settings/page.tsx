import { can, requirePerm } from "@/lib/support";
import * as B from "@/lib/billing";
import { ZoneHeader } from "@/components/console/table";
import Link from "next/link";
import { btnPrimary, Section } from "@/components/console/ui";
import { ActForm } from "@/components/console/link-forms";
import { GstSetting } from "@/components/console/gst";
import { setWalletGst } from "@/app/console/link-actions";
import { createAdminClient } from "@/lib/supabase/admin";
import { CompanyForm } from "@/components/console/billing-forms";

export const metadata = { title: "Company details" };

// Our company as invoices print it. Until the GSTIN and state are set, invoices are proforma.
export default async function BillingSettings() {
  const u = await requirePerm("money.view");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- core is not in the generated types
  const [s, { data: gst }] = await Promise.all([B.settings(u.email), (createAdminClient() as any).schema("core").from("gst_setting").select("is_on, pct").eq("kind", "wallet").maybeSingle()]);
  const online = !!(process.env.BILLING_RAZORPAY_KEY_ID && process.env.BILLING_RAZORPAY_KEY_SECRET);
  return (
    <div className="space-y-4">
      <ZoneHeader title="Company details" sub={s.ready ? "GSTIN and state set: new invoices are tax invoices." : "GSTIN or state not set: new invoices are proforma."} />
      <div className="grid items-start gap-4 xl:grid-cols-3">
        <div className="xl:col-span-2"><Section title="On every invoice">
          <CompanyForm company={s.company ?? {}} terms={typeof s.terms === "string" ? s.terms : ""} states={s.states ?? []} edit={can(u, "money.manage")} />
        </Section></div>
        <div className="space-y-4">
        {gst && (
          <Section title="GST on wallet recharges">
            <ActForm action={setWalletGst} submit="Save" btn={can(u, "money.manage") ? btnPrimary : "hidden"} className="space-y-4">
              <GstSetting key={`${gst.is_on}-${gst.pct}`} on={gst.is_on} pct={Number(gst.pct)} edit={can(u, "money.manage")} />
              {!s.ready && <p className="text-[13px] text-rose-700">Our GSTIN is not set. GST can be collected only once we are registered.</p>}
            </ActForm>
            <p className="mt-4 text-[13px] text-cx-text-2">GST on plans and quotes is set on the <Link href="/console/sales/rate-card" className="underline">rate card</Link>. Enter 0 there to leave it out.</p>
          </Section>
        )}
        <Section title="Online payment">
          <p className="text-[13.5px] leading-5 text-cx-text-2">{online
            ? "Razorpay is connected with our company keys. Customers can pay invoices online from their quote page."
            : "Not connected. Customers see bank, cheque and DD details only. To switch it on, an Owner adds our Razorpay keys as the console's secrets BILLING_RAZORPAY_KEY_ID, BILLING_RAZORPAY_KEY_SECRET and BILLING_RAZORPAY_WEBHOOK_SECRET (webhook: /api/billing/razorpay)."}</p>
          {s.updated_by && <p className="mt-3 text-[12.5px] text-cx-muted">Details last changed by {s.updated_by}</p>}
        </Section>
        </div>
      </div>
    </div>
  );
}
