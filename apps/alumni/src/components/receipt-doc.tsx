import { fmtDate, inr, rupeesInWords, MODE_LABEL, CITIZEN_LABEL, FUND_LABEL } from "@/lib/format";
import type { DonationReceipt, MembershipReceipt } from "@/lib/receipt";
import { Status } from "@/components/ui";
import { PrintButton } from "@/components/print-button";

const PAID_BY: Record<string, string> = { cash: "in cash", cheque: "by cheque", bank_transfer: "by bank transfer", upi: "by UPI", card: "by card", other: "" };

// A donation receipt as printed: donee, donor, amount in figures and words, mode, date, receipt number, 80G registration.
// Printing uses the browser's print dialog (save as PDF there); no PDF is made on the server.
export function DonationDoc({ r }: { r: DonationReceipt }) {
  const e = r.entity ?? {};
  const cancelled = r.status === "cancelled";
  return (
    <div className="max-w-[760px]">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 print:hidden">
        <span>{cancelled ? <Status tone="bad">Cancelled{r.cancel_reason ? `: ${r.cancel_reason}` : ""}</Status> : r.is_test ? <Status tone="warn">Test payment, no real money</Status> : r.eligible_80g ? <Status tone="ok">80G receipt</Status> : <Status tone="off">No 80G receipt: {r.not_eligible_why}</Status>}</span>
        <PrintButton />
      </div>
      <section className="rounded-[10px] border border-cx-line bg-cx-card p-5 print:border-0 print:p-0">
        {cancelled && r.receipt_number && <p className="mb-3 border border-cx-bad px-3 py-2 text-[13px] font-medium text-cx-bad">CANCELLED. This receipt number is void{r.receipt_void_reason ? `: ${r.receipt_void_reason}` : ""}.</p>}
        <div className="flex flex-wrap justify-between gap-4 border-b border-cx-line pb-4">
          <div>
            <p className="text-[18px] font-semibold text-cx-text">{e.name ?? r.org_name}</p>
            {e.address && <p className="whitespace-pre-line text-[13.5px] text-cx-text-2">{e.address}</p>}
            {e.pan && <p className="text-[13.5px] text-cx-text-2">PAN {e.pan}</p>}
          </div>
          <div className="text-right text-[13.5px]">
            {r.receipt_number && <p className="font-medium text-cx-text">Receipt {r.receipt_number}</p>}
            <p className="text-cx-text-2">Date {fmtDate(r.donated_on)}</p>
          </div>
        </div>
        <p className="py-4 text-[14.5px] leading-7 text-cx-text-2">
          Received with thanks from <b className="font-semibold text-cx-text">{r.donor_name}</b>
          {r.donor_pan && <> (PAN {r.donor_pan})</>}
          {r.donor_address && <>, {r.donor_address}</>}, the sum of <b className="font-semibold text-cx-text">{inr(r.amount)}</b> ({rupeesInWords(Number(r.amount))})
          {" "}{PAID_BY[r.mode] ?? ""}{r.reference ? ` (${r.reference})` : ""}, as a donation towards <b className="font-semibold text-cx-text">{r.campaign.title}</b> ({(FUND_LABEL[r.campaign.fund_type] ?? "").toLowerCase()} fund).
        </p>
        {r.eligible_80g && e.reg_80g && (
          <p className="border-t border-cx-line pt-4 text-[13px] leading-6 text-cx-text-2">
            This donation is eligible for deduction under section 80G of the Income-tax Act. Registration number {e.reg_80g}{e.reg_80g_valid_until ? `, valid until ${fmtDate(e.reg_80g_valid_until)}` : ""}.
            The donor certificate for the annual return is issued separately after the institution files its statement of donations.
          </p>
        )}
        <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-1 border-t border-cx-line pt-4 text-[13px] sm:grid-cols-4">
          <div><dt className="text-cx-muted">Donor</dt><dd className="text-cx-text">{CITIZEN_LABEL[r.donor_citizenship] ?? r.donor_citizenship}</dd></div>
          <div><dt className="text-cx-muted">Mode</dt><dd className="text-cx-text">{MODE_LABEL[r.mode] ?? r.mode}</dd></div>
          <div><dt className="text-cx-muted">Amount</dt><dd className="tabular-nums text-cx-text">{inr(r.amount)}</dd></div>
          <div><dt className="text-cx-muted">Status</dt><dd className="text-cx-text">{cancelled ? "Cancelled" : "Recorded"}</dd></div>
        </dl>
        {!r.full && <p className="mt-3 text-[12px] text-cx-faint">PAN and address are hidden on this screen; they are shown to finance and to the donor.</p>}
      </section>
    </div>
  );
}

// A membership dues receipt: not a donation and not an 80G receipt.
export function MembershipDoc({ r }: { r: MembershipReceipt }) {
  const e = r.entity ?? {};
  return (
    <div className="max-w-[760px]">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 print:hidden">
        <span>{r.status === "cancelled" ? <Status tone="bad">Cancelled{r.void_reason ? `: ${r.void_reason}` : ""}</Status> : r.is_test ? <Status tone="warn">Test payment, no real money</Status> : <Status tone="ok">Membership dues receipt</Status>}</span>
        <PrintButton />
      </div>
      <section className="rounded-[10px] border border-cx-line bg-cx-card p-5 print:border-0 print:p-0">
        <div className="flex flex-wrap justify-between gap-4 border-b border-cx-line pb-4">
          <div>
            <p className="text-[18px] font-semibold text-cx-text">{e.name ?? r.org_name}</p>
            {e.address && <p className="whitespace-pre-line text-[13.5px] text-cx-text-2">{e.address}</p>}
          </div>
          <div className="text-right text-[13.5px]">{r.receipt_number && <p className="font-medium text-cx-text">Receipt {r.receipt_number}</p>}</div>
        </div>
        <p className="py-4 text-[14.5px] leading-7 text-cx-text-2">
          Received with thanks from <b className="font-semibold text-cx-text">{r.member_name}</b> the sum of <b className="font-semibold text-cx-text">{inr(r.amount)}</b> ({rupeesInWords(Number(r.amount))})
          {r.mode ? ` ${PAID_BY[r.mode] ?? ""}` : ""}{r.reference ? ` (${r.reference})` : ""} as membership dues for <b className="font-semibold text-cx-text">{r.plan}</b>
          {r.ends_on ? <>, valid from {fmtDate(r.starts_on)} to {fmtDate(r.ends_on)}</> : r.starts_on ? <>, lifetime membership from {fmtDate(r.starts_on)}</> : null}.
        </p>
        <p className="border-t border-cx-line pt-4 text-[13px] leading-6 text-cx-text-2">Membership dues are not a donation. This receipt is not an 80G receipt and gives no tax deduction under section 80G.</p>
      </section>
    </div>
  );
}
