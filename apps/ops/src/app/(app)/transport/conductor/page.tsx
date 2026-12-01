import Link from "next/link";
import { redirect } from "next/navigation";
import { ActionForm, Submit } from "@/components/action-form";
import { Empty, PageHeader, Section, btnGhost, btnPrimary, inputCls, labelCls, linkCls } from "@/components/ui";
import { getTransport, fleet } from "@/lib/transport/data";
import { todayIST } from "@/lib/transport/days";
import { saveFuel } from "../actions";
import { CrewConsole, type ConsoleData } from "../_ui/console";

export const metadata = { title: "Crew console" };
type SP = Promise<Record<string, string | string[] | undefined>>;

// Drivers and conductors: today's run (a relief duty on the roster first, else the regular run). The desk can open any
// run of its routes with ?run=<id> to run a trip for a crew without a phone.
export default async function ConductorPage({ searchParams }: { searchParams: SP }) {
  const t = await getTransport();
  if (!t.modules.transport || (!t.crew && !t.canWrite)) redirect("/home");
  const sp = await searchParams;
  const run = Number(sp.run) || null;
  const { data, error } = await t.ldb.rpc("ops_crew_console", { p_assignment: run });
  const c = (data ?? null) as ConsoleData | null;
  const runs = !c && t.canWrite ? (await fleet(t)).runs.filter((a) => a.is_active) : [];
  const f = !c && runs.length ? await fleet(t) : null;

  return (
    <div className="mx-auto max-w-md md:max-w-4xl">
      <PageHeader title="Crew console" sub="Start the trip when the bus leaves; families see the bus while it runs.">
        {t.desk && <Link href="/transport/live" className={btnGhost}>Live buses</Link>}
      </PageHeader>
      {error ? <Section><Empty>The console could not be loaded. Please try again.</Empty></Section>
        : c ? (
          <>
            <CrewConsole data={c} />
            <div className="mt-4 grid gap-4 md:grid-cols-2">
              <Section title="Fuel filled">
                <ActionForm action={saveFuel} className="grid gap-3 sm:grid-cols-2" reset>
                  <input type="hidden" name="bus_id" value={c.bus.id} />
                  <div><label className={labelCls} htmlFor="fd">Date</label><input id="fd" name="filled_on" type="date" defaultValue={todayIST()} className={inputCls} /></div>
                  <div><label className={labelCls} htmlFor="fl">Litres</label><input id="fl" name="litres" inputMode="decimal" required className={inputCls} /></div>
                  <div><label className={labelCls} htmlFor="fa">Amount (₹)</label><input id="fa" name="amount" inputMode="decimal" className={inputCls} /></div>
                  <div><label className={labelCls} htmlFor="fo">Odometer (km)</label><input id="fo" name="odometer_km" inputMode="numeric" className={inputCls} /></div>
                  <div><Submit className={btnPrimary}>Save</Submit></div>
                </ActionForm>
              </Section>
              <Section title="Bus passes"><p className="text-[13.5px] text-cx-text-2">Check a rider&apos;s pass: <Link href="/transport/check-pass" className={linkCls}>Check a pass</Link>.</p></Section>
            </div>
          </>
        ) : runs.length && f ? (
          <Section title="Open a run" desc="You are not crew today. Pick a run to drive the console for it." flush>
            <ul className="divide-y divide-cx-line">
              {runs.map((a) => (
                <li key={a.id} className="px-5 py-2.5 text-[13.5px]">
                  <Link href={`/transport/conductor?run=${a.id}`} className={linkCls}>{f.buses.find((b) => b.id === a.bus_id)?.code}</Link>{" "}
                  {f.routes.find((r) => r.id === a.route_id)?.code} {f.routes.find((r) => r.id === a.route_id)?.name}
                </li>
              ))}
            </ul>
          </Section>
        ) : <Section><Empty>No bus is given to you today. The transport desk sets runs and the duty roster.</Empty></Section>}
    </div>
  );
}
