import { notFound } from "next/navigation";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { resolveEmployee } from "@/lib/employee-ref";
import { PrintButton } from "@/components/people/print-button";
import { PartATable, type PartA } from "@/components/statutory/part-a-table";

export const metadata = { title: "Form 130 Part A" };
export const dynamic = "force-dynamic";

const cell = "border border-gray-300 p-1.5";

// Form 130 Part A with the deposit details taken from the challan records (who was paid on which challan).
// The person's own page and the payroll, HR head and accounts people may open it; the database decides. Opening it shows the PAN, so it is logged.
export default async function Form130PartA({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ fy?: string }> }) {
  const { id } = await params;
  const { fy } = await searchParams;
  const now = new Date();
  const start = fy && /^\d{4}-04-01$/.test(fy) ? fy : `${now.getUTCMonth() >= 3 ? now.getUTCFullYear() : now.getUTCFullYear() - 1}-04-01`;
  const ctx = await getCtx();
  const emp = await resolveEmployee(ctx, id);
  if (!emp) notFound();
  const db = loose(ctx.db);
  const [{ data: d, error }, { data: a }] = await Promise.all([
    db.rpc("form130_data", { p_org: ctx.org.id, p_employee: emp, p_fy: start }),
    db.rpc("form130_part_a", { p_org: ctx.org.id, p_employee: emp, p_fy: start }),
  ]);
  if (error || !d || !a) notFound();
  const yr = Number(start.slice(0, 4));
  return (
    <div className="min-h-dvh bg-white text-black">
      <div className="mx-auto flex max-w-[900px] items-center gap-3 px-6 pt-5 print:hidden"><PrintButton /></div>
      <article className="mx-auto max-w-[900px] px-6 py-8 text-[13.5px] leading-6 print:px-0 print:py-0">
        <h1 className="text-[18px] font-semibold">Form 130, Part A: tax deducted and deposited</h1>
        <p className="text-[12.5px] text-gray-600">Tax year {yr}-{String(yr + 1).slice(2)}</p>
        <table className="mt-3 w-full border border-gray-400 text-left"><tbody>
          <tr><th className={cell + " w-1/3"}>Employer</th><td className={cell}>{d.employer.name}<br />{d.employer.address}</td></tr>
          <tr><th className={cell}>TAN and PAN of employer</th><td className={cell}>{d.employer.tan ?? "Not set"} · {d.employer.pan ?? "Not set"}</td></tr>
          <tr><th className={cell}>Employee</th><td className={cell}>{d.employee.name} ({d.employee.code}) {d.employee.designation ?? ""}</td></tr>
          <tr><th className={cell}>PAN of employee</th><td className={cell}>{d.employee.pan ?? "Not on record"}</td></tr>
        </tbody></table>
        <div className="mt-4"><PartATable data={a as PartA} /></div>
        <p className="mt-10">{d.employer.signatory ?? "Authorised signatory"}<br />{d.employer.signatory_title ?? ""}</p>
      </article>
    </div>
  );
}
