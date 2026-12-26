import { requireConfig } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtDate } from "@/lib/format";
import { Section, Table, td, Empty, inputCls, labelCls, btnPrimary, btnGhost, btnQuiet } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { Tabs } from "@/components/tabs";
import { addHoliday, importHolidays, deleteHoliday } from "../sla/actions";

export const metadata = { title: "Holidays" };
export const dynamic = "force-dynamic";

type Holiday = { id: number; day: string; name: string; business_hours_id: number | null };

function CalPick({ id, cals }: { id: string; cals: { id: number; name: string }[] }) {
  return (
    <div><label className={labelCls} htmlFor={id}>Applies to</label>
      <select id={id} name="business_hours_id" className={inputCls}><option value="">All working hours</option>{cals.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></div>
  );
}

export default async function Holidays() {
  const { db, org } = await requireConfig();
  const l = loose(db);
  const [h, c] = await Promise.all([
    l.from("holiday").select("id, day, name, business_hours_id").eq("org_id", org.id).order("day").limit(500),
    l.from("business_hours").select("id, name").eq("org_id", org.id).order("name"),
  ]);
  const list = (h.data ?? []) as Holiday[];
  // holidays copied from Eternity HR while the link is on (0575): read-only here
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const fromHr = new Set<number>(((await (db as any).schema("public").rpc("link_holiday_badges", { p_product: "desk", p_org: org.id })).data as number[] | null) ?? []);
  const cals = (c.data ?? []) as { id: number; name: string }[];
  const calName = (id: number | null) => (id === null ? "All working hours" : cals.find((x) => x.id === id)?.name ?? "");
  return (
    <div>
      <Tabs items={[{ href: "/settings/sla", label: "Time limits" }, { href: "/settings/hours", label: "Working hours" }, { href: "/settings/holidays", label: "Holidays" }]} />
      <p className="mb-4 max-w-3xl text-[13.5px] text-cx-text-2">Holidays are not counted in time limits that use working hours.</p>
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
        <Section title="Holidays" flush>
          {list.length ? (
            <Table head={[{ label: "Date" }, { label: "Holiday" }, { label: "Applies to" }, { label: "" }]}>
              {list.map((r) => (
                <tr key={r.id}>
                  <td className={`${td} whitespace-nowrap`}>{fmtDate(r.day + "T12:00:00+05:30")}</td>
                  <td className={td}>{r.name}{fromHr.has(r.id) ? <span className="ml-1.5 rounded border border-cx-line px-1.5 py-0.5 text-[11px] text-cx-muted" title="Change it in Eternity HR">from HR</span> : null}</td>
                  <td className={td}>{calName(r.business_hours_id)}</td>
                  <td className={`${td} text-right`}>{fromHr.has(r.id) ? null : <ActionForm action={deleteHoliday}><input type="hidden" name="id" value={r.id} /><Submit className={btnQuiet}>Remove</Submit></ActionForm>}</td>
                </tr>
              ))}
            </Table>
          ) : <Empty>No holidays yet. Add them below.</Empty>}
        </Section>
        <div className="space-y-4">
          <Section title="Add a holiday">
            <ActionForm action={addHoliday} reset className="space-y-3">
              <div><label className={labelCls} htmlFor="hd">Date</label><input id="hd" name="day" type="date" required className={inputCls} /></div>
              <div><label className={labelCls} htmlFor="hname">Name</label><input id="hname" name="name" required maxLength={120} className={inputCls} /></div>
              <CalPick id="hcal" cals={cals} />
              <Submit className={btnPrimary}>Add</Submit>
            </ActionForm>
          </Section>
          <Section title="Paste a list" desc="One per line: 2026-01-26, Republic Day (or 26/01/2026, Republic Day)">
            <ActionForm action={importHolidays} reset className="space-y-3">
              <label className="block text-[12.5px] text-cx-muted">Holiday list <textarea name="list" rows={6} required className={inputCls} aria-label="Holiday list" /></label>
              <CalPick id="hcal2" cals={cals} />
              <Submit className={btnGhost}>Add all</Submit>
            </ActionForm>
          </Section>
        </div>
      </div>
    </div>
  );
}
