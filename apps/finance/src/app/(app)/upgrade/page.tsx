import Link from "next/link";
import { getCtx } from "@/lib/context";
import { PageHeader, Section, btnPrimary, linkCls } from "@/components/ui";

export const metadata = { title: "Accounting books" };

export default async function Upgrade() {
  const ctx = await getCtx();
  const canChange = ctx.isOwner || ctx.isHead;
  const waiting = ctx.booksPlan && !ctx.books;
  return (
    <div>
      <PageHeader title="Accounting books" sub={ctx.org.name} />
      <div className="max-w-[640px]">
        <Section>
          {ctx.books ? (
            <p className="text-[14px] leading-6 text-cx-text-2">The accounting books are on for this organisation. <Link href="/home" className={linkCls}>Go to home</Link></p>
          ) : waiting ? (
            <div className="space-y-3 text-[14px] leading-6 text-cx-text-2">
              <p>Your plan includes the accounting books, but they have not been started yet.</p>
              {!ctx.setUp && ctx.isAdmin && <p><Link href="/setup" className={linkCls}>Set up the chart of accounts</Link></p>}
              <p>The finance head starts the books from a date. Fees and receipts keep working as they are.</p>
            </div>
          ) : (
            <div className="space-y-3 text-[14px] leading-6 text-cx-text-2">
              <p>This organisation uses Finance Basic: fees, receipts, concessions and scholarships.</p>
              <p>Accounting books (ledger, banking, GST and TDS, assets and reports) come with full Eternity Finance.</p>
              {canChange
                ? <Link href="/settings/billing" className={`${btnPrimary} mt-1`}>Change plan in Settings, Billing</Link>
                : <p>Ask the owner or finance head to change the plan.</p>}
            </div>
          )}
        </Section>
      </div>
    </div>
  );
}
