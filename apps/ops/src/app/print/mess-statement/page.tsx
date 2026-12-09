import { notFound } from "next/navigation";
import { messScope, MEAL_LABEL, monthLabel, monthStart, rupees } from "@/lib/mess/data";
import { fmtShort, todayIST } from "@/lib/format";
import { PrintButton } from "@/lib/purchase/print-button";

export const metadata = { title: "Caterer statement" };

type Line = { on_date: string; meal: string; students: number; guests: number; heads: number; rate: number | null; amount: number; caterer: string | null };

// The month's caterer statement to print or save as PDF: heads served by day and meal at the rate in force that day.
export default async function PrintStatement({ searchParams }: { searchParams: Promise<{ m?: string; month?: string }> }) {
  const sp = await searchParams;
  const s = await messScope(sp);
  if (!s.mess) notFound();
  const month = sp.month && /^\d{4}-\d{2}-01$/.test(sp.month) ? sp.month : monthStart(todayIST());
  const { data } = await s.ldb.rpc("ops_mess_vendor_statement", { p_mess: s.mess.unit_id, p_month: month });
  const lines = (data ?? []) as Line[];
  const total = lines.reduce((n, l) => n + Number(l.amount), 0);
  const heads = lines.reduce((n, l) => n + l.heads, 0);
  const caterer = [...new Set(lines.map((l) => l.caterer).filter(Boolean))].join(", ");
  return (
    <main className="mx-auto max-w-[860px] bg-white p-8 text-[13px] text-black print:p-0">
      <div className="mb-4 flex items-start justify-between print:hidden"><p className="text-[13px] text-neutral-500">Print this page or save it as a PDF.</p><PrintButton /></div>
      <header className="flex items-start justify-between border-b border-black pb-3">
        <div><h1 className="text-[20px] font-semibold">{s.ctx.school.name}</h1><p>Caterer statement: {s.mess.name}</p></div>
        <div className="text-right"><p className="text-[16px] font-semibold">{monthLabel(month)}</p><p>{caterer || "No caterer set"}</p></div>
      </header>
      <table className="mt-4 w-full border-collapse">
        <thead><tr className="border-y border-black text-left"><th className="py-1.5">Day</th><th>Meal</th><th className="text-right">Students</th><th className="text-right">Guests</th><th className="text-right">Heads</th><th className="text-right">Rate</th><th className="text-right">Amount</th></tr></thead>
        <tbody>{lines.map((l, i) => (
          <tr key={i} className="border-b border-neutral-300"><td className="py-1">{fmtShort(l.on_date)}</td><td>{MEAL_LABEL[l.meal] ?? l.meal}</td><td className="text-right">{l.students}</td><td className="text-right">{l.guests}</td>
            <td className="text-right">{l.heads}</td><td className="text-right">{l.rate === null ? "-" : rupees(l.rate)}</td><td className="text-right">{rupees(l.amount)}</td></tr>))}
        </tbody>
        <tfoot><tr className="font-semibold"><td colSpan={4} className="pt-2 text-right">Total</td><td className="pt-2 text-right">{heads}</td><td /><td className="pt-2 text-right">{rupees(total)}</td></tr></tfoot>
      </table>
      <p className="mt-3 text-[12px] text-neutral-600">Heads are students served at the counter (scanned or ticked) and guests written down; closed meals are left out.</p>
      <footer className="mt-16 flex justify-between"><p className="border-t border-black pt-1">Mess head</p><p className="border-t border-black pt-1">Caterer</p></footer>
    </main>
  );
}
