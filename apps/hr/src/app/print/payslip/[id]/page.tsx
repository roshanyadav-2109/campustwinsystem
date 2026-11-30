import { notFound } from "next/navigation";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtDate } from "@/lib/format";
import { inr, monthLabel } from "@/lib/payroll";
import { PrintButton } from "@/components/people/print-button";

export const metadata = { title: "Payslip" };
export const dynamic = "force-dynamic";

type Line = { code: string; label: string; kind: string; amount: number; arrears: string | null };

// A payslip laid out to print or save as PDF with the browser. The database
// function decides who may open it (payroll, HR Head, Accounts once approved, the
// employee once approved) and logs every opening.
export default async function PayslipPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^\d+$/.test(id)) notFound();
  const ctx = await getCtx();
  const { data: p } = await loose(ctx.db).rpc("payslip_get", { p_payslip: Number(id) });
  if (!p) notFound();
  // The photo shows only to someone row security lets see this employee.
  const { data: ph } = await ctx.db.from("employee").select("photo_key").eq("org_id", ctx.org.id).eq("id", p.employee_id).maybeSingle();
  const photo = !!ph?.photo_key;
  const s = p.snapshot as Record<string, string | null>;
  const lines = (p.lines ?? []) as Line[];
  const earn = lines.filter((l) => l.kind === "earning");
  const ded = lines.filter((l) => l.kind === "deduction");
  const perq = lines.filter((l) => l.kind === "perquisite");
  const notes = (p.notes ?? []) as string[];
  const label = (l: Line) => l.label;

  return (
    <div className="min-h-dvh bg-white text-black">
      <div className="mx-auto flex max-w-[800px] items-center gap-3 px-6 pt-5 print:hidden"><PrintButton /></div>
      <article className="mx-auto max-w-[800px] px-6 py-8 text-[13.5px] print:px-0 print:py-0">
        <header className="mb-4 flex items-end justify-between border-b border-black pb-3">
          <div className="flex items-center gap-3">
            {photo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={`/employees/${p.employee_id}/photo`} alt="" width={48} height={48} className="h-12 w-12 rounded-full border border-black object-cover" />
            ) : null}
            <p className="text-[20px] font-semibold">{p.org}</p>
          </div>
          <p className="text-[14px]">Payslip for {monthLabel(p.month)}</p>
        </header>
        {p.run_status !== "approved" && p.run_status !== "paid" && <p className="mb-3 border border-black px-2 py-1 text-[12px]">Draft: this run is not approved yet.</p>}
        <dl className="mb-5 grid grid-cols-2 gap-x-6 gap-y-1">
          <div className="flex gap-2"><dt className="w-28 text-gray-600">Employee</dt><dd>{s.name} ({s.code})</dd></div>
          <div className="flex gap-2"><dt className="w-28 text-gray-600">Designation</dt><dd>{s.designation ?? ""}</dd></div>
          <div className="flex gap-2"><dt className="w-28 text-gray-600">Department</dt><dd>{s.department ?? ""}</dd></div>
          <div className="flex gap-2"><dt className="w-28 text-gray-600">Location</dt><dd>{s.location ?? ""}</dd></div>
          <div className="flex gap-2"><dt className="w-28 text-gray-600">Date of joining</dt><dd>{s.joined ? fmtDate(s.joined) : ""}</dd></div>
          <div className="flex gap-2"><dt className="w-28 text-gray-600">PAN</dt><dd>{s.pan ?? ""}</dd></div>
          <div className="flex gap-2"><dt className="w-28 text-gray-600">UAN</dt><dd>{s.uan ?? ""}</dd></div>
          <div className="flex gap-2"><dt className="w-28 text-gray-600">Bank account</dt><dd>{s.account ?? ""} {s.bank ?? ""}</dd></div>
          <div className="flex gap-2"><dt className="w-28 text-gray-600">Days in month</dt><dd>{p.days_in_month}</dd></div>
          <div className="flex gap-2"><dt className="w-28 text-gray-600">Paid days</dt><dd>{p.paid_days}{Number(p.lop_days) > 0 ? ` (loss of pay ${p.lop_days})` : ""}</dd></div>
        </dl>
        <div className="grid grid-cols-2 gap-6">
          <table className="w-full border-collapse">
            <thead><tr className="border-y border-black text-left"><th className="py-1">Earnings</th><th className="py-1 text-right">Amount</th></tr></thead>
            <tbody>{earn.map((l, i) => <tr key={i}><td className="py-0.5">{label(l)}</td><td className="py-0.5 text-right tabular-nums">{inr(l.amount)}</td></tr>)}</tbody>
            <tfoot><tr className="border-t border-black font-semibold"><td className="py-1">Gross pay</td><td className="py-1 text-right tabular-nums">{inr(p.gross)}</td></tr></tfoot>
          </table>
          <table className="w-full border-collapse">
            <thead><tr className="border-y border-black text-left"><th className="py-1">Deductions</th><th className="py-1 text-right">Amount</th></tr></thead>
            <tbody>{ded.length ? ded.map((l, i) => <tr key={i}><td className="py-0.5">{label(l)}</td><td className="py-0.5 text-right tabular-nums">{inr(l.amount)}</td></tr>) : <tr><td className="py-0.5">None</td><td /></tr>}</tbody>
            <tfoot><tr className="border-t border-black font-semibold"><td className="py-1">Total deductions</td><td className="py-1 text-right tabular-nums">{inr(p.deduction)}</td></tr></tfoot>
          </table>
        </div>
        <p className="mt-5 border-y border-black py-2 text-[16px] font-semibold">Net pay: Rs {inr(p.net)}</p>
        {perq.length > 0 && (
          <table className="mt-3 w-full border-collapse text-[12.5px]">
            <thead><tr className="border-b border-black text-left"><th className="py-1">Taxable benefits (not paid in cash, not in the pay above)</th><th className="py-1 text-right">Amount</th></tr></thead>
            <tbody>{perq.map((l, i) => <tr key={i}><td className="py-0.5">{label(l)}</td><td className="py-0.5 text-right tabular-nums">{inr(l.amount)}</td></tr>)}</tbody>
          </table>
        )}
        {notes.length > 0 && <ul className="mt-3 list-disc pl-5 text-[12px] text-gray-700">{notes.map((n, i) => <li key={i}>{String(n)}</li>)}</ul>}
        {p.note && <p className="mt-3 text-[12px] text-gray-700">{p.note}</p>}
        <footer className="mt-8 text-[11px] text-gray-500">Computer-generated payslip. Powered by Eternity.</footer>
      </article>
    </div>
  );
}
