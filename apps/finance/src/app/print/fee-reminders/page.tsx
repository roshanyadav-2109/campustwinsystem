import { feeCtx } from "@/lib/fees";
import { loose } from "@/lib/loose";
import { amt, fmtDate, todayIST } from "@/lib/format";
import { ReminderButtons } from "./record-button";

export const metadata = { title: "Fee reminder letters" };
export const dynamic = "force-dynamic";

type Letter = { payer_id: number; name: string; admission_no: string; class: string | null; section: string | null; guardian: string | null; letter_no: number; overdue: number; due_soon: number;
  items: { label: string; head: string; due: string; balance: number; overdue: boolean }[] };

// One letter per page for each ticked payer (up to 200). The text is plain and the same for every institution; the institution's name comes from its settings.
export default async function FeeReminderLetters({ searchParams }: { searchParams: Promise<{ p?: string | string[]; asof?: string; ahead?: string }> }) {
  const { db, org } = await feeCtx("all");
  const sp = await searchParams;
  const ids = [...new Set((Array.isArray(sp.p) ? sp.p : sp.p ? [sp.p] : []).filter((x) => /^\d{1,15}$/.test(x)).map(Number))].slice(0, 200);
  const asOf = /^\d{4}-\d{2}-\d{2}$/.test(sp.asof ?? "") ? sp.asof! : todayIST();
  const ahead = Math.min(90, Math.max(0, Number(sp.ahead ?? 7) || 0));
  const l = loose(db);
  const [{ data }, st] = await Promise.all([
    ids.length ? l.rpc("fee_letters", { p_org: org.id, p_payers: ids, p_as_of: asOf, p_ahead: ahead }) : Promise.resolve({ data: [] }),
    db.from("settings").select("legal_name").eq("org_id", org.id).maybeSingle(),
  ]);
  const letters = (data ?? []) as Letter[];
  const inst = st.data?.legal_name || org.name;
  return (
    <div className="mx-auto max-w-[760px] bg-white p-6 text-[13.5px] text-black print:p-0">
      <style>{`@media print { .no-print { display: none !important; } body { background: #fff; } .letter { break-after: page; } } @page { margin: 16mm; }`}</style>
      <div className="no-print mb-4 flex items-center justify-between">
        <a href="/fees/reminders" className="text-[13px] text-cx-link hover:underline">Back to reminders</a>
        <ReminderButtons payers={letters.map((x) => x.payer_id)} asOf={asOf} ahead={ahead} />
      </div>
      {letters.length === 0 && <p>No students were chosen.</p>}
      {letters.map((x) => (
        <section key={x.payer_id} className="letter mb-10 min-h-[240mm]">
          <h1 className="text-center text-[18px] font-semibold">{inst}</h1>
          <p className="mt-4 text-right">Date: {fmtDate(asOf)}</p>
          <p className="mt-2">To,<br />{x.guardian ? `${x.guardian}, guardian of ` : "The Parent or Guardian of "}<b>{x.name}</b><br />Admission no {x.admission_no}{x.class ? `, class ${x.class}${x.section ? " " + x.section : ""}` : ""}</p>
          <p className="mt-4 font-semibold">Subject: Fee reminder {x.letter_no}{x.letter_no === 1 ? "" : " (follow-up)"}</p>
          <p className="mt-3">Dear Sir or Madam,</p>
          <p className="mt-2">{Number(x.overdue) > 0
            ? `Our records show that fees of Rs ${amt(x.overdue)} are overdue for the student named above${Number(x.due_soon) > 0 ? `, and Rs ${amt(x.due_soon)} more falls due shortly` : ""}. The details are below.`
            : `Fees of Rs ${amt(x.due_soon)} fall due shortly for the student named above. The details are below.`}</p>
          <table className="mt-3 w-full border-collapse text-[13px]">
            <thead><tr className="border-y border-black"><th className="py-1 text-left">Fee</th><th className="py-1 text-left">Due date</th><th className="py-1 text-right">Amount (Rs)</th></tr></thead>
            <tbody>{x.items.map((i, k) => <tr key={k} className="border-b border-neutral-200"><td className="py-1">{i.head} ({i.label})</td><td className="py-1">{fmtDate(i.due)}{i.overdue ? ", overdue" : ""}</td><td className="py-1 text-right tabular-nums">{amt(i.balance)}</td></tr>)}</tbody>
            <tfoot><tr className="border-t border-black font-semibold"><td className="py-1" colSpan={2}>Total</td><td className="py-1 text-right tabular-nums">{amt(Number(x.overdue) + Number(x.due_soon))}</td></tr></tfoot>
          </table>
          <p className="mt-4">Kindly pay at the fee counter or by bank transfer, and quote the admission number. If you have already paid, please ignore this letter or send us the receipt number so that we can correct our records.</p>
          <p className="mt-8">Yours faithfully,<br />Accounts office, {inst}</p>
        </section>
      ))}
    </div>
  );
}
