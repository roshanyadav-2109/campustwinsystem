import Link from "next/link";
import { notFound } from "next/navigation";
import { requireBooks } from "@/lib/context";
import { loose } from "@/lib/loose";
import { amt, fmtDate, fyOf, todayIST, KIND_LABEL } from "@/lib/format";
import { PageHeader, Section, Empty, inputBase, btnGhost, td } from "@/components/ui";
import { PrintButton } from "@/components/print-button";

export const metadata = { title: "Statement of account" };
const isDay = (s?: string) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + "T00:00:00Z"));

// A customer's or vendor's statement of account: every invoice, bill, receipt and payment with a running balance. Print it to send.
export default async function Statement({ params, searchParams }: { params: Promise<{ party: string }>; searchParams: Promise<{ from?: string; to?: string }> }) {
  const { db, org } = await requireBooks();
  const { party: raw } = await params;
  if (!/^\d+$/.test(raw)) notFound();
  const id = Number(raw), sp = await searchParams, l = loose(db);
  const to = isDay(sp.to) ? sp.to! : todayIST();
  const from = isDay(sp.from) && sp.from! <= to ? sp.from! : fyOf(to).start;
  const [{ data: p }, { data, error }, { data: s }] = await Promise.all([
    l.from("party").select("id, name, kind, gstin, address, phone").eq("org_id", org.id).eq("id", id).maybeSingle(),
    l.rpc("party_statement", { p_org: org.id, p_party: id, p_from: from, p_to: to }),
    l.from("settings").select("legal_name").eq("org_id", org.id).maybeSingle(),
  ]);
  if (!p) notFound();
  const rows = (data ?? []) as { row_type: string; date: string; voucher_id: number | null; kind: string | null; number: string | null; narration: string | null; debit: number | null; credit: number | null; balance: number }[];
  const close = rows.length ? Number(rows[rows.length - 1].balance) : 0;
  const owes = p.kind === "vendor" ? close < 0 ? `You owe ${amt(-close)}` : close > 0 ? `Advance paid ${amt(close)}` : "Settled" : close > 0 ? `Owes you ${amt(close)}` : close < 0 ? `Advance received ${amt(-close)}` : "Settled";
  return (
    <div>
      <style>{`@media print { header, nav, aside, .no-print { display: none !important; } body { background: #fff; } }`}</style>
      <PageHeader title={p.name} sub={`Statement of account, ${fmtDate(from)} to ${fmtDate(to)}`}>
        <span className="no-print flex gap-2"><Link href={`/parties/${id}`} className={btnGhost}>Party</Link><PrintButton /></span>
      </PageHeader>
      <form className="no-print mb-3 flex flex-wrap items-center gap-2">
        <label htmlFor="from" className="text-[13px] text-cx-muted">From</label><input id="from" name="from" type="date" defaultValue={from} className={`${inputBase} w-auto`} />
        <label htmlFor="to" className="text-[13px] text-cx-muted">To</label><input id="to" name="to" type="date" defaultValue={to} className={`${inputBase} w-auto`} />
        <button className={btnGhost}>Show</button>
      </form>
      <div className="hidden print:block"><p className="text-[16px] font-semibold">{s?.legal_name ?? org.name}</p><p className="text-[12px]">Statement for {p.name}{p.gstin ? `, GSTIN ${p.gstin}` : ""}</p></div>
      <Section flush>
        {error ? <p role="alert" className="px-5 py-6 text-[13.5px] text-cx-bad">{error.message}</p> : rows.length <= 1 && Number(rows[0]?.balance ?? 0) === 0 ? <Empty>No entries in this period.</Empty> : (
          <div className="overflow-x-auto"><table className="w-full text-[13.5px]">
            <thead><tr className="border-b border-cx-line text-left text-[12.5px] text-cx-muted">
              <th className="px-3 py-2.5 pl-5 font-medium">Date</th><th className="px-3 py-2.5 font-medium">Particulars</th>
              <th className="px-3 py-2.5 text-right font-medium">Debit</th><th className="px-3 py-2.5 text-right font-medium">Credit</th><th className="px-3 py-2.5 pr-5 text-right font-medium">Balance</th>
            </tr></thead>
            <tbody className="divide-y divide-cx-line">
              {rows.map((r, i) => (
                <tr key={i} className={r.row_type === "opening" ? "bg-cx-raised/60 font-medium text-cx-text" : ""}>
                  <td className={td}>{r.row_type === "opening" ? "" : fmtDate(r.date)}</td>
                  <td className={td}>{r.row_type === "opening" ? "Opening balance" : <>{r.voucher_id ? <Link href={`/v/${r.voucher_id}`} className="text-cx-link hover:underline">{KIND_LABEL[r.kind ?? ""] ?? r.kind} {r.number}</Link> : r.kind}{r.narration ? ` - ${r.narration}` : ""}</>}</td>
                  <td className={`${td} text-right tabular-nums`}>{r.debit ? amt(r.debit) : ""}</td><td className={`${td} text-right tabular-nums`}>{r.credit ? amt(r.credit) : ""}</td>
                  <td className={`${td} text-right tabular-nums`}>{amt(Math.abs(Number(r.balance)))} {Number(r.balance) >= 0 ? "Dr" : "Cr"}</td>
                </tr>
              ))}
              <tr className="bg-cx-raised font-semibold text-cx-text"><td className={td} /><td className={td}>Closing: {owes}</td><td className={td} /><td className={td} /><td className={`${td} text-right tabular-nums`}>{amt(Math.abs(close))} {close >= 0 ? "Dr" : "Cr"}</td></tr>
            </tbody>
          </table></div>
        )}
      </Section>
      <p className="mt-2 text-[12px] text-cx-faint">Debit is what the party owes you; credit is what you owe the party or what they have paid.</p>
    </div>
  );
}
