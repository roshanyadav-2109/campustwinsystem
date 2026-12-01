/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from "next/link";
import { ActionForm, Submit } from "@/components/action-form";
import { Empty, PageHeader, Section, Status, Table, btnGhost, btnPrimary, inputBase, inputCls, labelCls, td, linkCls } from "@/components/ui";
import { requireDesk, fleet, staffOptions, money, DOC_KIND, BUS_DOC_KINDS, CREW_DOC_KINDS, SERVICE_KIND } from "@/lib/transport/data";
import { addDays, todayIST } from "@/lib/transport/days";
import { fmtDate } from "@/lib/format";
import { deleteRecord, saveDocument, saveFuel, saveService } from "../actions";
import { Btn } from "../_ui/forms";

export const metadata = { title: "Papers, service, fuel" };
type SP = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

// Vehicle papers (RC, insurance, fitness, permit, PUC, road tax) and crew papers (licence, badge, police verification)
// with expiry, service history with the next due date or km, and fuel fills with km per litre.
export default async function RecordsPage({ searchParams }: { searchParams: SP }) {
  const t = await requireDesk();
  const sp = await searchParams;
  const tab = ["docs", "service", "fuel"].includes(one(sp.tab)) ? one(sp.tab) : "docs";
  const bus = Number(one(sp.bus)) || null;
  const today = todayIST();
  const [f, staff] = await Promise.all([fleet(t), staffOptions(t)]);
  const busIds = bus ? [bus] : f.buses.map((b) => b.id);
  const writeBus = (id: number) => t.writeGroups.some((g) => g.id === f.buses.find((b) => b.id === id)?.ops_unit_id)
    || f.runs.some((a) => a.bus_id === id && a.is_active && t.writeGroups.some((g) => g.id === f.routes.find((r) => r.id === a.route_id)?.ops_unit_id));
  const busCode = (id: number | null) => f.buses.find((b) => b.id === id)?.code ?? "";
  const crewIds = [...new Set(f.runs.flatMap((a) => [a.driver_staff_id, a.conductor_staff_id]).filter((x): x is number => !!x))];
  const crewName = (id: number | null) => staff.find((s) => s.id === id)?.name ?? `Staff #${id}`;
  const tabHref = (k: string) => `/transport/records?tab=${k}${bus ? `&bus=${bus}` : ""}`;
  const writableBuses = f.buses.filter((b) => writeBus(b.id));
  const busSel = (
    <select name="bus_id" defaultValue={bus ?? undefined} className={inputCls}>
      {writableBuses.map((b) => <option key={b.id} value={b.id}>{b.code} {b.registration_no ?? ""}</option>)}
    </select>
  );

  let body: React.ReactNode = null;
  if (tab === "docs") {
    const q = t.ldb.schema("ops").from("bus_document").select("id, bus_id, staff_id, kind, doc_no, issued_on, expires_on, notes").order("expires_on", { ascending: true, nullsFirst: false }).limit(500);
    const { data } = bus ? await q.eq("bus_id", bus) : await q;
    const docs = ((data ?? []) as any[]).filter((d) => !d.bus_id || busIds.includes(d.bus_id));
    const tone = (d: any) => !d.expires_on ? "off" : d.expires_on < today ? "bad" : d.expires_on <= addDays(today, 30) ? "warn" : "ok";
    body = (
      <>
        <Section title="Papers" flush>
          {docs.length === 0 ? <Empty>No papers recorded.</Empty> : (
            <Table head={[{ label: "For" }, { label: "Paper" }, { label: "Number" }, { label: "Issued" }, { label: "Valid until" }, { label: "" }]}>
              {docs.map((d) => (
                <tr key={d.id}>
                  <td className={td}>{d.bus_id ? `Bus ${busCode(d.bus_id)}` : crewName(d.staff_id)}</td>
                  <td className={td}>{DOC_KIND[d.kind] ?? d.kind}</td>
                  <td className={td}>{d.doc_no}</td>
                  <td className={td}>{fmtDate(d.issued_on)}</td>
                  <td className={td}><Status tone={tone(d)}>{d.expires_on ? fmtDate(d.expires_on) : "No expiry"}{d.expires_on && d.expires_on < today ? " (expired)" : ""}</Status></td>
                  <td className={td}>{t.canWrite && <Btn action={deleteRecord} fields={{ table: "bus_document", id: d.id }} label="Remove" quiet confirm="Remove this paper?" />}</td>
                </tr>
              ))}
            </Table>
          )}
        </Section>
        {t.canWrite && (
          <div className="mt-4 grid gap-4 lg:grid-cols-2">
            {writableBuses.length > 0 && (
              <Section title="Add a bus paper">
                <ActionForm action={saveDocument} className="grid gap-3 sm:grid-cols-2" reset>
                  <div><label className={labelCls}>Bus</label>{busSel}</div>
                  <div><label className={labelCls}>Paper</label><select name="kind" className={inputCls}>{BUS_DOC_KINDS.map((k) => <option key={k} value={k}>{DOC_KIND[k]}</option>)}</select></div>
                  <div><label className={labelCls}>Number</label><input name="doc_no" maxLength={60} className={inputCls} /></div>
                  <div><label className={labelCls}>Issued</label><input name="issued_on" type="date" className={inputCls} /></div>
                  <div><label className={labelCls}>Valid until</label><input name="expires_on" type="date" className={inputCls} /></div>
                  <div><label className={labelCls}>Notes</label><input name="notes" maxLength={300} className={inputCls} /></div>
                  <div><Submit className={btnPrimary}>Add paper</Submit></div>
                </ActionForm>
              </Section>
            )}
            {crewIds.length > 0 && (
              <Section title="Add a crew paper" desc="Driving licence, badge or police verification of a driver or conductor on your routes.">
                <ActionForm action={saveDocument} className="grid gap-3 sm:grid-cols-2" reset>
                  <div><label className={labelCls}>Crew member</label>
                    <select name="staff_id" className={inputCls}>{crewIds.map((id) => <option key={id} value={id}>{crewName(id)}</option>)}</select></div>
                  <div><label className={labelCls}>Paper</label><select name="kind" className={inputCls}>{CREW_DOC_KINDS.map((k) => <option key={k} value={k}>{DOC_KIND[k]}</option>)}</select></div>
                  <div><label className={labelCls}>Number</label><input name="doc_no" maxLength={60} className={inputCls} /></div>
                  <div><label className={labelCls}>Issued</label><input name="issued_on" type="date" className={inputCls} /></div>
                  <div><label className={labelCls}>Valid until</label><input name="expires_on" type="date" className={inputCls} /></div>
                  <div><label className={labelCls}>Notes</label><input name="notes" maxLength={300} className={inputCls} /></div>
                  <div><Submit className={btnPrimary}>Add paper</Submit></div>
                </ActionForm>
              </Section>
            )}
          </div>
        )}
      </>
    );
  } else if (tab === "service") {
    const { data } = busIds.length
      ? await t.ldb.schema("ops").from("bus_service").select("*").in("bus_id", busIds).order("done_on", { ascending: false }).limit(300)
      : { data: [] };
    const rows = (data ?? []) as any[];
    const latest = new Map<number, any>();
    for (const r of rows) if (!latest.has(r.bus_id)) latest.set(r.bus_id, r);
    body = (
      <>
        <Section title="Next service due" flush>
          {latest.size === 0 ? <Empty>No service recorded yet.</Empty> : (
            <Table head={[{ label: "Bus" }, { label: "Last" }, { label: "Next due" }]}>
              {[...latest.values()].map((r) => (
                <tr key={r.bus_id}>
                  <td className={td}>{busCode(r.bus_id)}</td>
                  <td className={td}>{SERVICE_KIND[r.kind]} on {fmtDate(r.done_on)}{r.odometer_km ? ` at ${r.odometer_km.toLocaleString("en-IN")} km` : ""}</td>
                  <td className={td}>{r.next_due_on || r.next_due_km ? (
                    <Status tone={r.next_due_on && r.next_due_on < today ? "bad" : r.next_due_on && r.next_due_on <= addDays(today, 7) ? "warn" : "ok"}>
                      {[r.next_due_on && fmtDate(r.next_due_on), r.next_due_km && `${r.next_due_km.toLocaleString("en-IN")} km`].filter(Boolean).join(" or ")}</Status>) : ""}</td>
                </tr>
              ))}
            </Table>
          )}
        </Section>
        <div className="mt-4">
          <Section title="History" flush>
            {rows.length === 0 ? <Empty>Nothing yet.</Empty> : (
              <Table head={[{ label: "Date" }, { label: "Bus" }, { label: "Work" }, { label: "Odometer", right: true }, { label: "Cost", right: true }, { label: "Garage" }, { label: "" }]}>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td className={td}>{fmtDate(r.done_on)}</td><td className={td}>{busCode(r.bus_id)}</td>
                    <td className={td}>{SERVICE_KIND[r.kind]}{r.notes ? ` · ${r.notes}` : ""}</td>
                    <td className={`${td} text-right tabular-nums`}>{r.odometer_km?.toLocaleString("en-IN")}</td>
                    <td className={`${td} text-right tabular-nums`}>{money(r.cost)}</td><td className={td}>{r.vendor}</td>
                    <td className={td}>{writeBus(r.bus_id) && <Btn action={deleteRecord} fields={{ table: "bus_service", id: r.id }} label="Remove" quiet confirm="Remove this record?" />}</td>
                  </tr>
                ))}
              </Table>
            )}
          </Section>
        </div>
        {writableBuses.length > 0 && (
          <div className="mt-4">
            <Section title="Record a service or repair">
              <ActionForm action={saveService} className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(150px,1fr))]" reset>
                <div><label className={labelCls}>Bus</label>{busSel}</div>
                <div><label className={labelCls}>Work</label><select name="kind" className={inputCls}>{Object.entries(SERVICE_KIND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
                <div><label className={labelCls}>Date</label><input name="done_on" type="date" defaultValue={today} required className={inputCls} /></div>
                <div><label className={labelCls}>Odometer (km)</label><input name="odometer_km" inputMode="numeric" className={inputCls} /></div>
                <div><label className={labelCls}>Cost (₹)</label><input name="cost" inputMode="decimal" className={inputCls} /></div>
                <div><label className={labelCls}>Garage</label><input name="vendor" maxLength={120} className={inputCls} /></div>
                <div><label className={labelCls}>Next due on</label><input name="next_due_on" type="date" className={inputCls} /></div>
                <div><label className={labelCls}>or at (km)</label><input name="next_due_km" inputMode="numeric" className={inputCls} /></div>
                <div className="[grid-column:1/-1]"><label className={labelCls}>Notes</label><input name="notes" maxLength={500} className={inputCls} /></div>
                <div><Submit className={btnPrimary}>Save</Submit></div>
              </ActionForm>
            </Section>
          </div>
        )}
      </>
    );
  } else {
    const from = /^\d{4}-\d{2}-\d{2}$/.test(one(sp.from)) ? one(sp.from) : addDays(today, -30);
    const [{ data: sum }, { data: fills }] = await Promise.all([
      t.ldb.rpc("ops_fuel_summary", { p_from: from, p_to: today }),
      busIds.length ? t.ldb.schema("ops").from("bus_fuel_log").select("*").in("bus_id", busIds).gte("filled_on", from).order("filled_on", { ascending: false }).limit(300) : Promise.resolve({ data: [] }),
    ]);
    const s = ((sum ?? []) as any[]).filter((x) => busIds.includes(x.bus_id));
    body = (
      <>
        <form className="mb-3 flex items-end gap-2" action="/transport/records">
          <input type="hidden" name="tab" value="fuel" />{bus && <input type="hidden" name="bus" value={bus} />}
          <div><label className={labelCls} htmlFor="from">From</label><input id="from" name="from" type="date" defaultValue={from} className={inputBase} /></div>
          <button className={btnGhost}>Show</button>
        </form>
        <Section title="By bus" desc="Km per litre counts the litres filled after the first reading in the period." flush>
          {s.length === 0 ? <Empty>No fuel fills in this period.</Empty> : (
            <Table head={[{ label: "Bus" }, { label: "Fills", right: true }, { label: "Litres", right: true }, { label: "Spent", right: true }, { label: "Km", right: true }, { label: "Km per litre", right: true }]}>
              {s.map((x) => (
                <tr key={x.bus_id}>
                  <td className={td}>{x.bus_code}</td><td className={`${td} text-right`}>{x.fills}</td><td className={`${td} text-right tabular-nums`}>{Number(x.litres).toFixed(1)}</td>
                  <td className={`${td} text-right tabular-nums`}>{money(x.amount)}</td><td className={`${td} text-right tabular-nums`}>{x.km ?? ""}</td>
                  <td className={`${td} text-right tabular-nums`}>{x.km_per_litre ?? ""}</td>
                </tr>
              ))}
            </Table>
          )}
        </Section>
        <div className="mt-4">
          <Section title="Fills" flush>
            {(fills ?? []).length === 0 ? <Empty>None.</Empty> : (
              <Table head={[{ label: "Date" }, { label: "Bus" }, { label: "Litres", right: true }, { label: "Amount", right: true }, { label: "Odometer", right: true }, { label: "Pump" }, { label: "" }]}>
                {((fills ?? []) as any[]).map((x) => (
                  <tr key={x.id}>
                    <td className={td}>{fmtDate(x.filled_on)}</td><td className={td}>{busCode(x.bus_id)}</td>
                    <td className={`${td} text-right tabular-nums`}>{Number(x.litres).toFixed(1)}{x.full_tank ? "" : " (part)"}</td>
                    <td className={`${td} text-right tabular-nums`}>{money(x.amount)}</td><td className={`${td} text-right tabular-nums`}>{x.odometer_km?.toLocaleString("en-IN")}</td>
                    <td className={td}>{x.station}</td>
                    <td className={td}>{writeBus(x.bus_id) && <Btn action={deleteRecord} fields={{ table: "bus_fuel_log", id: x.id }} label="Remove" quiet confirm="Remove this fill?" />}</td>
                  </tr>
                ))}
              </Table>
            )}
          </Section>
        </div>
        {writableBuses.length > 0 && (
          <div className="mt-4">
            <Section title="Record a fuel fill">
              <ActionForm action={saveFuel} className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(150px,1fr))]" reset>
                <div><label className={labelCls}>Bus</label>{busSel}</div>
                <div><label className={labelCls}>Date</label><input name="filled_on" type="date" defaultValue={today} required className={inputCls} /></div>
                <div><label className={labelCls}>Litres</label><input name="litres" inputMode="decimal" required className={inputCls} /></div>
                <div><label className={labelCls}>Amount (₹)</label><input name="amount" inputMode="decimal" className={inputCls} /></div>
                <div><label className={labelCls}>Odometer (km)</label><input name="odometer_km" inputMode="numeric" className={inputCls} /></div>
                <div><label className={labelCls}>Pump</label><input name="station" maxLength={120} className={inputCls} /></div>
                <div><Submit className={btnPrimary}>Save</Submit></div>
              </ActionForm>
            </Section>
          </div>
        )}
      </>
    );
  }

  return (
    <div>
      <PageHeader title="Papers, service, fuel" sub={bus ? `Bus ${busCode(bus)}` : undefined}>
        {bus && <Link href={`/transport/records?tab=${tab}`} className={btnGhost}>All buses</Link>}
      </PageHeader>
      <nav className="mb-4 flex gap-1 border-b border-cx-line" aria-label="Sections">
        {[["docs", "Papers"], ["service", "Service"], ["fuel", "Fuel"]].map(([k, l]) => (
          <Link key={k} href={tabHref(k)} aria-current={tab === k ? "page" : undefined}
            className={`-mb-px border-b-2 px-3 py-2 text-[13.5px] ${tab === k ? "border-cx-text font-medium text-cx-text" : "border-transparent text-cx-text-2 hover:text-cx-text"}`}>{l}</Link>
        ))}
      </nav>
      {body}
      {!t.canWrite && <p className="mt-3 text-[12.5px] text-cx-muted">You can look at these records; your route group&apos;s staff change them. <Link href="/transport" className={linkCls}>Back</Link></p>}
    </div>
  );
}
