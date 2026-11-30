import Link from "next/link";
import { requireBooks } from "@/lib/context";
import { loose } from "@/lib/loose";
import { todayIST, fyOf, fmtDate, amt } from "@/lib/format";
import { PageHeader, Section, Table, td, linkCls, btnGhost, inputBase, Status } from "@/components/ui";
import { OpeningForm } from "@/components/voucher-opening";
import { saveOpening } from "../ledger-actions";

export const metadata = { title: "Opening balances" };

export default async function Opening({ searchParams }: { searchParams: Promise<{ fy?: string }> }) {
  const { db, org, isAdmin } = await requireBooks();
  const sp = await searchParams;
  const here = fyOf(todayIST()).label;
  const fy = /^\d{4}-\d{2}$/.test(sp.fy ?? "") ? sp.fy! : here;
  const l = loose(db);
  const [{ data: rows }, { data: posted }, { data: accts }, { data: parties }] = await Promise.all([
    l.from("opening_balance").select("account_id, party_id, debit, credit").eq("org_id", org.id).eq("fy", fy).order("id").limit(2000),
    l.from("voucher").select("id, number, date, status").eq("org_id", org.id).eq("kind", "opening").eq("status", "posted").gte("date", `${fy.slice(0, 4)}-04-01`).lte("date", `${Number(fy.slice(0, 4)) + 1}-03-31`).limit(1),
    l.from("account").select("id, code, name").eq("org_id", org.id).eq("is_group", false).eq("active", true).in("root_type", ["asset", "liability", "equity"]).order("code").limit(1000),
    l.from("party").select("id, name").eq("org_id", org.id).eq("active", true).order("name").limit(2000),
  ]);
  const accounts = (accts ?? []) as { id: number; code: string; name: string }[];
  const pnames = new Map(((parties ?? []) as { id: number; name: string }[]).map((p) => [p.id, p.name]));
  const anames = new Map(accounts.map((a) => [a.id, `${a.code} ${a.name}`]));
  const done = (posted ?? [])[0] as { id: number; number: string; date: string } | undefined;
  const list = (rows ?? []) as { account_id: number; party_id: number | null; debit: string; credit: string }[];
  const y0 = Number(here.slice(0, 4));
  const years = [y0 - 3, y0 - 2, y0 - 1, y0, y0 + 1].map((y) => `${y}-${String((y + 1) % 100).padStart(2, "0")}`);

  return (
    <div>
      <PageHeader title="Opening balances" sub="What the books start with: bank, cash, dues, funds. Needed once, when you move from another system.">
        <form className="flex items-center gap-2">
          <label htmlFor="fy" className="sr-only">Financial year</label>
          <select id="fy" name="fy" defaultValue={fy} className={`${inputBase} w-auto`}>{years.map((y) => <option key={y} value={y}>{y}</option>)}</select>
          <button className={btnGhost}>Show</button>
        </form>
      </PageHeader>
      {done ? (
        <Section title={`Posted for ${fy}`} desc={`${done.number}, dated ${fmtDate(done.date)}. To change them, cancel that voucher and enter them again.`}>
          <Table head={[{ label: "Account" }, { label: "Customer or vendor" }, { label: "Debit", right: true }, { label: "Credit", right: true }]}>
            {list.map((r, i) => (
              <tr key={i}>
                <td className={td}>{anames.get(r.account_id)}</td><td className={td}>{r.party_id ? pnames.get(r.party_id) : ""}</td>
                <td className={`${td} text-right tabular-nums`}>{amt(r.debit, true)}</td><td className={`${td} text-right tabular-nums`}>{amt(r.credit, true)}</td>
              </tr>
            ))}
          </Table>
          <p className="mt-3"><Status tone="ok">Posted</Status> <Link href={`/v/${done.id}`} className={linkCls}>Open the voucher</Link></p>
        </Section>
      ) : isAdmin ? (
        <Section title={`Opening balances for ${fy}`} desc="Debits must equal credits. Income and expense accounts start from zero each year, so they are not listed.">
          <OpeningForm
            fy={fy} accounts={accounts} parties={(parties ?? []) as { id: number; name: string }[]} save={saveOpening}
            initial={list.map((r) => ({ account: String(r.account_id), party: r.party_id ? String(r.party_id) : "", debit: Number(r.debit) ? String(r.debit) : "", credit: Number(r.credit) ? String(r.credit) : "" }))}
          />
        </Section>
      ) : <Section><p className="text-[14px] text-cx-text-2">Opening balances for {fy} have not been posted yet. A finance head enters them.</p></Section>}
    </div>
  );
}
