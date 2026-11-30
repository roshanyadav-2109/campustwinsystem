import { requireBooks } from "@/lib/context";
import { todayIST, fyOf } from "@/lib/format";
import { PageHeader, Section, inputCls, labelCls, btnPrimary } from "@/components/ui";
import { TALLY_PARTS } from "@/lib/tally/decode";

export const metadata = { title: "Export" };

export default async function ExportPage() {
  const { isOwner, isHead } = await requireBooks();
  const fy = fyOf(todayIST()).label;
  return (
    <div className="space-y-4">
      <PageHeader title="Export" sub="Your data is yours. Take it to Tally, or take all of it with you." />
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Section title="Tally XML" desc="Ledgers with opening balances, then vouchers, in TallyPrime's import format. Cancelled vouchers are left out. In Tally import the masters first, then the vouchers.">
          <form action="/api/export/tally" method="get" className="space-y-3">
            <div><label htmlFor="fy" className={labelCls}>Financial year</label><input id="fy" name="fy" defaultValue={fy} pattern="\d{4}-\d{2}" required className={inputCls} /></div>
            <div><label htmlFor="part" className={labelCls}>Contents</label>
              <select id="part" name="part" className={inputCls}>{TALLY_PARTS.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></div>
            <button className={btnPrimary}>Download</button>
          </form>
        </Section>
        <Section title="All data" desc="Every table of this organisation as one JSON file (or a table at a time as CSV): books, parties, fees, assets, budgets and the audit trail. Passwords, tokens and keys are never included. Only the owner and the finance head can do this, and it is recorded in the audit trail.">
          {isOwner || isHead ? <a href="/api/data-export" className={btnPrimary}>Download everything (JSON)</a> : <p className="text-[13.5px] text-cx-muted">Ask the owner or the finance head.</p>}
        </Section>
      </div>
    </div>
  );
}
