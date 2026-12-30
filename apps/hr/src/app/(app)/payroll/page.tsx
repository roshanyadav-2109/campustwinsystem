import Link from "next/link";
import { loose } from "@/lib/loose";
import { requirePayOrOwner, canManagePay, inr, periodLabel, FREQ, RUN_STATUS, withCampusTotals, type CampusTotals } from "@/lib/payroll";
import { todayIST } from "@/lib/format";
import { PageHeader, Empty, Chip, inputCls, labelCls, btnPrimary, btnGhost } from "@/components/ui";
import { Icon } from "@/components/icons";
import { Panel } from "@/components/panel";
import { Pic } from "@/components/pic";
import { Split } from "@/components/split";
import { PaySteps } from "@/components/payroll/steps";
import { WhenPaid } from "@/components/payroll/when-paid";
import { ActionForm, Submit } from "@/components/action-form";
import { createRun } from "./actions";

export const metadata = { title: "Monthly salary" };

type Run = { id: number; month: string; frequency: string; period_start: string; period_end: string; status: string; employee_count: number; total_gross: number | null; total_deduction: number | null; total_net: number | null; created_at: string };

export default async function Payroll() {
  const ctx = await requirePayOrOwner();
  const [{ data }, { data: ct }] = await Promise.all([
    loose(ctx.db).from("payroll_run").select("id, month, frequency, period_start, period_end, status, employee_count, total_gross, total_deduction, total_net, created_at")
      .eq("org_id", ctx.org.id).order("month", { ascending: false }).order("id", { ascending: false }),
    loose(ctx.db).rpc("run_campus_totals", { p_org: ctx.org.id }),
  ]);
  // 0900: someone limited to some campuses sees the totals of their campuses only
  const runs = ((data ?? []) as Run[]).map((r) => withCampusTotals(r, (ct ?? null) as CampusTotals));
  const manage = canManagePay(ctx);
  const lastMonth = new Date(todayIST() + "T00:00:00Z");
  lastMonth.setUTCDate(1); lastMonth.setUTCMonth(lastMonth.getUTCMonth() - 1);

  const [now, ...before] = runs;
  const tone = (x: string) => (x === "paid" || x === "approved" ? "ok" : x === "reversed" ? "bad" : "warn");
  const money = (n: number) => `₹${inr(n)}`;
  const form = manage && (
    <Panel button={<><Icon name="plus" size={16} />Prepare salary</>} title="Prepare salary" className={btnPrimary}>
      <div className="mb-5 flex justify-center"><Pic name="money" size={104} /></div>
      <ActionForm action={createRun} className="space-y-4">
        <WhenPaid options={Object.entries(FREQ)} month={lastMonth.toISOString().slice(0, 7)} />
        <div>
          <label htmlFor="run-note" className={labelCls}>Note</label>
          <input id="run-note" name="note" maxLength={300} className={inputCls} />
        </div>
        <Submit className={`${btnPrimary} w-full`} pending="Starting and calculating">Prepare salary</Submit>
      </ActionForm>
    </Panel>
  );

  return (
    <div>
      <PageHeader title="Monthly salary">{form}</PageHeader>
      {!now ? <div className="edge rounded-xl bg-white"><Empty pic="money">No salary prepared yet</Empty></div> : (
        <section aria-label="Newest month" className="edge mb-3 grid items-center gap-x-10 gap-y-6 rounded-xl bg-white p-6 max-sm:p-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <div>
            <div className="flex items-center gap-4">
              <Pic name="money" size={92} className="max-sm:!h-16 max-sm:!w-16" />
              <div className="min-w-0">
                <p className="text-[15px]">{periodLabel(now)}</p>
                {now.total_net != null ? <p className="text-[30px] font-bold leading-10 tracking-[-0.02em] tabular-nums max-sm:text-[24px] max-sm:leading-8">{money(Number(now.total_net))}</p> : <p className="text-[17px] font-semibold leading-8">Not ready yet</p>}
                <p className="text-[14px] text-cx-text-2">Take-home for {now.employee_count} {now.employee_count === 1 ? "person" : "people"}</p>
              </div>
            </div>
            {now.total_net != null && <div className="mt-5"><Split a={Number(now.total_net)} b={Number(now.total_deduction ?? 0)} an="Take-home" bn="Cut" fmt={money} /></div>}
          </div>
          <div className="flex flex-col items-center gap-6">
            {now.status === "reversed" ? <Chip tone="bad">{RUN_STATUS.reversed}</Chip> : <PaySteps status={now.status} />}
            <Link href={`/payroll/${now.id}`} className={`${now.status === "paid" || now.status === "reversed" ? btnGhost : btnPrimary} !h-11 !px-8 max-sm:w-full`}>{now.status === "paid" || now.status === "reversed" ? "Open" : "Continue"}</Link>
          </div>
        </section>
      )}
      {before.length > 0 && (
        <section>
          <h2 className="mb-2.5 mt-6 text-[16px] font-semibold tracking-[-0.01em]">Earlier</h2>
          <ul className="grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(290px,1fr))]">
            {before.map((r) => (
              <li key={r.id}>
                <Link href={`/payroll/${r.id}`} className="edge flex h-full flex-col gap-3.5 rounded-xl bg-white px-5 py-4 transition-colors hover:border-cx-main">
                  <span className="flex items-start justify-between gap-3">
                    <span className="min-w-0"><span className="block text-[15px]">{periodLabel(r)}</span><b className="block text-[21px] font-bold leading-8 tracking-[-0.02em] tabular-nums">{r.total_net != null ? money(Number(r.total_net)) : "N/A"}</b><span className="block text-[13px] text-cx-text-2">{r.employee_count} {r.employee_count === 1 ? "person" : "people"}{r.frequency !== "monthly" ? `, ${(FREQ[r.frequency] ?? r.frequency).toLowerCase()}` : ""}</span></span>
                    <Chip tone={tone(r.status)}>{RUN_STATUS[r.status] ?? r.status}</Chip>
                  </span>
                  {r.total_net != null && <Split a={Number(r.total_net)} b={Number(r.total_deduction ?? 0)} an="Take-home" bn="Cut" fmt={money} />}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
