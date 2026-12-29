import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase";
import { requireStrong } from "@/lib/strong";
import { loose } from "@/lib/loose";
import { fmtDate } from "@/lib/format";
import { inr, monthLabel } from "@/lib/payroll";
import { PrintButton } from "@/components/people/print-button";

export const metadata = { title: "Payslip" };
export const dynamic = "force-dynamic";

type Line = { code: string; label: string; kind: string; amount: number };

// A payslip for a person who has left, read only. The database function checks the signed-in person is the
// former employee the payslip belongs to and that its run was approved.
export default async function FormerPayslip({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^\d+$/.test(id)) notFound();
  await requireStrong((await (await createClient()).auth.getClaims()).data?.claims);
  const { data: p } = await loose(await createClient()).rpc("former_payslip_get", { p_payslip: Number(id) });
  if (!p) notFound();
  const s = p.snapshot as Record<string, string | null>;
  const lines = (p.lines ?? []) as Line[];
  const earn = lines.filter((l) => l.kind === "earning");
  const ded = lines.filter((l) => l.kind === "deduction");
  return (
    <div className="min-h-dvh bg-white text-black">
      <div className="mx-auto flex max-w-[800px] items-center gap-3 px-6 pt-5 print:hidden"><PrintButton /></div>
      <article className="mx-auto max-w-[800px] px-6 py-8 text-[13.5px] print:px-0 print:py-0">
        <header className="mb-4 flex items-end justify-between border-b border-black pb-3">
          <p className="text-[20px] font-semibold">{p.org}</p>
          <p className="text-[14px]">Payslip for {monthLabel(p.month)}</p>
        </header>
        <dl className="mb-5 grid grid-cols-2 gap-x-6 gap-y-1">
          <div className="flex gap-2"><dt className="w-28 text-gray-600">Employee</dt><dd>{s.name} ({s.code})</dd></div>
          <div className="flex gap-2"><dt className="w-28 text-gray-600">Job title</dt><dd>{s.designation ?? ""}</dd></div>
          <div className="flex gap-2"><dt className="w-28 text-gray-600">Date of joining</dt><dd>{s.joined ? fmtDate(s.joined) : ""}</dd></div>
          <div className="flex gap-2"><dt className="w-28 text-gray-600">Paid days</dt><dd>{p.paid_days} of {p.days_in_month}</dd></div>
        </dl>
        <div className="grid grid-cols-2 gap-6">
          <table className="w-full border-collapse">
            <thead><tr className="border-y border-black text-left"><th className="py-1">Earnings</th><th className="py-1 text-right">Amount</th></tr></thead>
            <tbody>{earn.map((l, i) => <tr key={i}><td className="py-0.5">{l.label}</td><td className="py-0.5 text-right tabular-nums">{inr(l.amount)}</td></tr>)}</tbody>
            <tfoot><tr className="border-t border-black font-semibold"><td className="py-1">Gross pay</td><td className="py-1 text-right tabular-nums">{inr(p.gross)}</td></tr></tfoot>
          </table>
          <table className="w-full border-collapse">
            <thead><tr className="border-y border-black text-left"><th className="py-1">Money cut</th><th className="py-1 text-right">Amount</th></tr></thead>
            <tbody>{ded.length ? ded.map((l, i) => <tr key={i}><td className="py-0.5">{l.label}</td><td className="py-0.5 text-right tabular-nums">{inr(l.amount)}</td></tr>) : <tr><td className="py-0.5">None</td><td /></tr>}</tbody>
            <tfoot><tr className="border-t border-black font-semibold"><td className="py-1">Total deductions</td><td className="py-1 text-right tabular-nums">{inr(p.deduction)}</td></tr></tfoot>
          </table>
        </div>
        <p className="mt-5 border-y border-black py-2 text-[16px] font-semibold">Take-home pay: Rs {inr(p.net)}</p>
        <footer className="mt-8 text-[11px] text-gray-500">Computer-generated payslip. Powered by Eternity.</footer>
      </article>
    </div>
  );
}
