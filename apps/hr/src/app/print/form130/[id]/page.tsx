import { notFound } from "next/navigation";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { resolveEmployee } from "@/lib/employee-ref";
import { PrintButton } from "@/components/people/print-button";

export const metadata = { title: "Form 130" };
export const dynamic = "force-dynamic";

type Money = number | string | null | undefined;
const rs = (n: Money) => Number(n ?? 0).toLocaleString("en-IN", { maximumFractionDigits: 2 });
const cell = "border border-gray-300 p-1.5";

// Form 130: the yearly tax certificate (replaces Form 16). Opening it shows the PAN, so the database logs it.
// "Print or save as PDF" uses the browser, so no PDF code runs on the server.
export default async function Form130({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ fy?: string }> }) {
  const { id } = await params;
  const { fy } = await searchParams;
  const now = new Date();
  const start = fy && /^\d{4}-04-01$/.test(fy) ? fy : `${now.getUTCMonth() >= 3 ? now.getUTCFullYear() : now.getUTCFullYear() - 1}-04-01`;
  const ctx = await getCtx();
  const emp = await resolveEmployee(ctx, id);
  if (!emp) notFound();
  const { data: d, error } = await loose(ctx.db).rpc("form130_data", { p_org: ctx.org.id, p_employee: emp, p_fy: start });
  if (error || !d) notFound();
  const sm = d.summary;
  const yr = Number(start.slice(0, 4));
  return (
    <div className="min-h-dvh bg-white text-black">
      <div className="mx-auto flex max-w-[800px] items-center gap-3 px-6 pt-5 print:hidden"><PrintButton /></div>
      <article className="mx-auto max-w-[800px] px-6 py-8 text-[13.5px] leading-6 print:px-0 print:py-0">
        <h1 className="text-[18px] font-semibold">Form 130: certificate of tax deducted from salary</h1>
        <p className="text-[12.5px] text-gray-600">Tax year {yr}-{String(yr + 1).slice(2)} · {sm.regime === "old" ? "old" : "new"} tax regime</p>

        <h2 className="mt-5 text-[14px] font-semibold">Part A</h2>
        <table className="mt-1 w-full border border-gray-400 text-left"><tbody>
          <tr><th className={cell + " w-1/3"}>Employer</th><td className={cell}>{d.employer.name}<br />{d.employer.address}</td></tr>
          <tr><th className={cell}>TAN and PAN of employer</th><td className={cell}>{d.employer.tan ?? "Not set"} · {d.employer.pan ?? "Not set"}</td></tr>
          <tr><th className={cell}>Employee</th><td className={cell}>{d.employee.name} ({d.employee.code}) {d.employee.designation ?? ""}</td></tr>
          <tr><th className={cell}>PAN of employee</th><td className={cell}>{d.employee.pan ?? "Not on record"}</td></tr>
        </tbody></table>
        <table className="mt-3 w-full border border-gray-400 text-left">
          <thead><tr><th className={cell}>Quarter</th><th className={cell + " text-right"}>Tax deducted</th><th className={cell}>Deposit details (BSR code, serial, date)</th></tr></thead>
          <tbody>{["q1", "q2", "q3", "q4"].map((q, i) => (
            <tr key={q}><td className={cell}>Q{i + 1}</td><td className={cell + " text-right"}>{rs(d.tds_by_quarter?.[q])}</td><td className={cell + " text-gray-500"}>From the organisation&apos;s challan records</td></tr>
          ))}</tbody>
        </table>

        <h2 className="mt-5 text-[14px] font-semibold">Part B</h2>
        <table className="mt-1 w-full border border-gray-400 text-left"><tbody>
          <tr><td className={cell}>Salary from this employer</td><td className={cell + " text-right"}>{rs(sm.salary_this_employer)}</td></tr>
          <tr><td className={cell}>Income reported from an earlier employer or earlier months</td><td className={cell + " text-right"}>{rs(sm.previous_income)}</td></tr>
          <tr><td className={cell}>Standard deduction</td><td className={cell + " text-right"}>{rs(sm.deductions?.std)}</td></tr>
          {sm.regime === "old" ? (
            <>
              <tr><td className={cell}>House rent allowance exempt</td><td className={cell + " text-right"}>{rs(sm.deductions?.hra_exempt)}</td></tr>
              <tr><td className={cell}>Savings and investments (with PF, capped)</td><td className={cell + " text-right"}>{rs(sm.deductions?.d80c)}</td></tr>
              <tr><td className={cell}>Other declared deductions</td><td className={cell + " text-right"}>{rs(sm.deductions?.other)}</td></tr>
              <tr><td className={cell}>Professional Tax</td><td className={cell + " text-right"}>{rs(sm.deductions?.pt)}</td></tr>
            </>
          ) : (
            <tr><td className={cell}>Employer pension contribution</td><td className={cell + " text-right"}>{rs(sm.deductions?.other)}</td></tr>
          )}
          <tr><th className={cell + " text-left"}>Taxable income</th><td className={cell + " text-right font-semibold"}>{rs(sm.taxable_income)}</td></tr>
          <tr><th className={cell + " text-left"}>Tax payable (with cess)</th><td className={cell + " text-right font-semibold"}>{rs(sm.tax_payable)}</td></tr>
          <tr><td className={cell}>Tax deducted (this employer and earlier)</td><td className={cell + " text-right"}>{rs(sm.tds_total)}</td></tr>
          <tr><td className={cell}>Balance payable (or excess, if negative)</td><td className={cell + " text-right"}>{rs(sm.balance)}</td></tr>
        </tbody></table>

        <p className="mt-6">Certified that the tax shown has been deducted and deposited as stated.</p>
        <p className="mt-10">{d.employer.signatory ?? "Authorised signatory"}<br />{d.employer.signatory_title ?? ""}</p>
      </article>
    </div>
  );
}
