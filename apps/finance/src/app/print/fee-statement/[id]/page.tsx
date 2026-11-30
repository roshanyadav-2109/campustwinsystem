import { notFound } from "next/navigation";
import { feeCtx } from "@/lib/fees";
import { loose } from "@/lib/loose";
import { amt, fmtDate, todayIST } from "@/lib/format";
import { PrintButton } from "../../receipt/[id]/print-button";

export const metadata = { title: "Fee statement" };
export const dynamic = "force-dynamic";

// A printable fee statement for one payer: every demand and receipt with a running balance, and what is still due.
export default async function FeeStatementPrint({ params }: { params: Promise<{ id: string }> }) {
  const { db, org } = await feeCtx("all");
  const { id: raw } = await params;
  if (!/^\d+$/.test(raw)) notFound();
  const id = Number(raw), l = loose(db);
  const { data: p } = await l.from("payer").select("id, name, admission_no, class_key, section, guardian_name, phone").eq("org_id", org.id).eq("id", id).maybeSingle();
  if (!p) notFound();
  const [stmt, due, st] = await Promise.all([
    l.rpc("fee_payer_statement", { p_org: org.id, p_payer: id }),
    l.from("fee_demand_line").select("due_date, balance, demand:fee_demand!fee_demand_line_org_id_demand_id_fkey(label, status), head:fee_head!fee_demand_line_org_id_head_id_fkey(name)").eq("payer_id", id).gt("balance", 0).order("due_date"),
    db.from("settings").select("legal_name").eq("org_id", org.id).maybeSingle(),
  ]);
  const rows = (stmt.data ?? []) as { date: string; voucher: string; narration: string; debit: number; credit: number; balance: number }[];
  const open = ((due.data ?? []) as { due_date: string; balance: number; demand: { label: string; status: string }; head: { name: string } }[]).filter((x) => x.demand.status === "open");
  const owed = open.reduce((s, x) => s + Number(x.balance), 0);
  const today = todayIST();
  return (
    <div className="mx-auto max-w-[760px] bg-white p-6 text-[13.5px] text-black print:p-0">
      <style>{`@media print { .no-print { display: none !important; } body { background: #fff; } } @page { margin: 12mm; }`}</style>
      <div className="no-print mb-4 flex items-center justify-between">
        <a href={`/fees/payers/${id}`} className="text-[13px] text-cx-link hover:underline">Back to {p.name}</a>
        <PrintButton />
      </div>
      <h1 className="text-center text-[18px] font-semibold">{st.data?.legal_name || org.name}</h1>
      <p className="text-center text-[15px] font-medium">Fee statement as on {fmtDate(today)}</p>
      <div className="mt-3 text-[13px]">
        <p>Name: <b>{p.name}</b>, admission no <b>{p.admission_no}</b>{p.class_key ? `, class ${p.class_key}${p.section ? " " + p.section : ""}` : ""}</p>
        {p.guardian_name && <p>Guardian: {p.guardian_name}{p.phone ? `, ${p.phone}` : ""}</p>}
      </div>
      <table className="mt-3 w-full border-collapse text-[13px]">
        <thead><tr className="border-y border-black"><th className="py-1 text-left">Date</th><th className="py-1 text-left">Particulars</th><th className="py-1 text-right">Charged</th><th className="py-1 text-right">Paid</th><th className="py-1 text-right">Balance</th></tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-b border-neutral-200">
              <td className="py-1">{fmtDate(r.date)}</td><td className="py-1">{r.voucher ? `${r.voucher} ` : ""}{r.narration}</td>
              <td className="py-1 text-right tabular-nums">{Number(r.debit) ? amt(r.debit) : ""}</td><td className="py-1 text-right tabular-nums">{Number(r.credit) ? amt(r.credit) : ""}</td>
              <td className="py-1 text-right tabular-nums">{amt(r.balance)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-3 text-[14px] font-semibold">{owed > 0 ? `Due now: ${amt(owed)}` : "Nothing is due."}</p>
      {open.length > 0 && (
        <table className="mt-1 w-full border-collapse text-[13px]">
          <tbody>{open.map((x, i) => <tr key={i}><td className="py-0.5">{x.head.name} ({x.demand.label})</td><td className="py-0.5">due {fmtDate(x.due_date)}{x.due_date < today ? ", overdue" : ""}</td><td className="py-0.5 text-right tabular-nums">{amt(x.balance)}</td></tr>)}</tbody>
        </table>
      )}
      <p className="mt-6 text-[12px]">Authorised signatory</p>
    </div>
  );
}
