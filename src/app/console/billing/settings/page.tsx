import { can, requirePerm } from "@/lib/support";
import * as B from "@/lib/billing";
import { ZoneHeader } from "@/components/console/table";
import { Section } from "@/components/console/ui";
import { CompanyForm } from "@/components/console/billing-forms";

export const metadata = { title: "Company details" };

// Our company as invoices print it. Until the GSTIN and state are set, invoices are proforma.
export default async function BillingSettings() {
  const u = await requirePerm("money.view");
  const s = await B.settings(u.email);
  const online = !!(process.env.BILLING_RAZORPAY_KEY_ID && process.env.BILLING_RAZORPAY_KEY_SECRET);
  return (
    <div className="space-y-4">
      <ZoneHeader title="Company details" sub={s.ready ? "GSTIN and state set: new invoices are tax invoices." : "GSTIN or state not set: new invoices are proforma."} />
      <div className="grid items-start gap-4 xl:grid-cols-3">
        <div className="xl:col-span-2"><Section title="On every invoice">
          <CompanyForm company={s.company ?? {}} terms={typeof s.terms === "string" ? s.terms : ""} states={s.states ?? []} edit={can(u, "money.manage")} />
        </Section></div>
        <Section title="Online payment">
          <p className="text-[13.5px] leading-5 text-cx-text-2">{online
            ? "Razorpay is connected with our company keys. Customers can pay invoices online from their quote page."
            : "Not connected. Customers see bank, cheque and DD details only. To switch it on, an Owner adds our Razorpay keys as the console's secrets BILLING_RAZORPAY_KEY_ID, BILLING_RAZORPAY_KEY_SECRET and BILLING_RAZORPAY_WEBHOOK_SECRET (webhook: /api/billing/razorpay)."}</p>
          {s.updated_by && <p className="mt-3 text-[12.5px] text-cx-muted">Details last changed by {s.updated_by}</p>}
        </Section>
      </div>
    </div>
  );
}
