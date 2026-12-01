/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from "next/link";
import { ActionForm, Submit } from "@/components/action-form";
import { Empty, PageHeader, Section, Status, Table, btnPrimary, inputCls, labelCls, td, linkCls } from "@/components/ui";
import { requireDesk, fleet, groupName, money } from "@/lib/transport/data";
import { saveRoute } from "../actions";

export const metadata = { title: "Routes and stops" };

export default async function RoutesPage() {
  const t = await requireDesk();
  const f = await fleet(t);
  const ids = f.routes.map((r) => r.id);
  const [{ data: stops }, { data: riders }] = await Promise.all([
    ids.length ? t.ldb.schema("ops").from("route_stop").select("route_id").in("route_id", ids) : Promise.resolve({ data: [] }),
    ids.length && t.yearId ? t.ldb.schema("ops").from("student_transport").select("route_id").in("route_id", ids).eq("academic_year_id", t.yearId).eq("is_active", true) : Promise.resolve({ data: [] }),
  ]);
  const count = (rows: any[] | null, id: number) => (rows ?? []).filter((x) => x.route_id === id).length;

  return (
    <div>
      <PageHeader title="Routes and stops" sub="Each route belongs to a route group (depot or transport desk); a group's staff run only its routes." />
      <Section title="Routes" flush>
        {f.routes.length === 0 ? <Empty>No routes yet.</Empty> : (
          <Table head={[{ label: "Route" }, { label: "Group" }, { label: "Stops", right: true }, { label: "Riders", right: true }, { label: "Bus" }, { label: "Fee a year", right: true }, { label: "" }]}>
            {f.routes.map((r) => {
              const run = f.runs.find((a) => a.route_id === r.id && a.is_active);
              return (
                <tr key={r.id}>
                  <td className={td}><Link href={`/transport/routes/${r.id}`} className={linkCls}>{r.code}</Link> {r.name}</td>
                  <td className={td}>{groupName(t, r.ops_unit_id)}</td>
                  <td className={`${td} text-right tabular-nums`}>{count(stops, r.id)}</td>
                  <td className={`${td} text-right tabular-nums`}>{count(riders, r.id)}</td>
                  <td className={td}>{run ? f.buses.find((b) => b.id === run.bus_id)?.code : <span className="text-cx-faint">none</span>}</td>
                  <td className={`${td} text-right tabular-nums`}>{money(r.annual_fee)}</td>
                  <td className={td}>{!r.is_active && <Status tone="off">Off</Status>}</td>
                </tr>
              );
            })}
          </Table>
        )}
      </Section>

      {t.writeGroups.length > 0 && (
        <div className="mt-4">
          <Section title="Add a route">
            <ActionForm action={saveRoute} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5" reset>
              <div><label className={labelCls} htmlFor="code">Code</label><input id="code" name="code" required maxLength={12} placeholder="R5" className={inputCls} /></div>
              <div className="lg:col-span-2"><label className={labelCls} htmlFor="name">Name</label><input id="name" name="name" required maxLength={80} placeholder="Baner and Aundh" className={inputCls} /></div>
              <div><label className={labelCls} htmlFor="group">Route group</label>
                <select id="group" name="group" className={inputCls}>{t.writeGroups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select></div>
              <div><label className={labelCls} htmlFor="annual_fee">Fee a year (₹)</label><input id="annual_fee" name="annual_fee" inputMode="decimal" className={inputCls} /></div>
              <div className="sm:col-span-2 lg:col-span-5"><Submit className={btnPrimary}>Add route</Submit></div>
            </ActionForm>
          </Section>
        </div>
      )}
    </div>
  );
}
