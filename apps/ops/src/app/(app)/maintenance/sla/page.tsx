import { requireArea, headsArea } from "@/lib/context";
import { loose } from "@/lib/loose";
import { PageHeader, Section, Empty, Table, td, inputCls, labelCls, btnPrimary, btnQuiet } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { MaintenanceTabs } from "@/lib/facilities/tabs";
import { CATEGORIES, PRIORITIES, catLabel, prioLabel } from "@/lib/facilities/labels";
import { saveSla, deleteSla } from "../actions";

export const metadata = { title: "Time to fix" };

const DEFAULTS: [string, number][] = [["urgent", 4], ["high", 24], ["normal", 72], ["low", 168]];

// Time-to-fix rules (SLA): hours by priority, optionally for one kind of work. The head of facilities sets them.
export default async function Sla() {
  const ctx = await requireArea("facilities");
  const canEdit = headsArea(ctx, "facilities") && !ctx.readOnly;
  const { data } = await loose(ctx.db).from("sla_policy").select("id, category, priority, respond_hours, resolve_hours").order("category").order("priority");
  const rows = (data ?? []) as { id: number; category: string; priority: string; respond_hours: number | null; resolve_hours: number }[];
  // 0424: first response against "respond within" (default urgent 1 h, high 4 h, normal 24 h, low 72 h)
  const [{ data: lateRows }, { data: st }] = await Promise.all([loose(ctx.db).rpc("opsg_response_late"), loose(ctx.db).rpc("opsg_response_stats", { p_days: 30 })]);
  const late = (lateRows ?? []) as { id: number; title: string; priority: string; location: string | null; created_at: string; hours_late: number }[];
  const stats = (st ?? {}) as { answered?: number; on_time?: number; avg_hours?: number | null; waiting?: number; waiting_late?: number };
  return (
    <>
      <PageHeader title="Time to fix" sub="Each new request gets a fix-by time from these rules: a rule for its kind of work first, else the rule for any kind, else the default." />
      <MaintenanceTabs />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-4">
          <Section phone flush title="Waiting for a first response" desc={`Last 30 days: ${stats.answered ?? 0} answered, ${stats.on_time ?? 0} on time${stats.avg_hours != null ? `, ${stats.avg_hours} h on average` : ""}; ${stats.waiting ?? 0} waiting, ${stats.waiting_late ?? 0} past the time.`}>
            {late.length ? (
              <Table head={[{ label: "Request" }, { label: "Priority" }, { label: "Where" }, { label: "Late", right: true }]}>
                {late.map((r) => (
                  <tr key={r.id}>
                    <td className={td}><a href={`/maintenance/${r.id}`} className="text-cx-link hover:underline">#{r.id} {r.title}</a></td>
                    <td className={td}>{prioLabel(r.priority)}</td><td className={td}>{r.location ?? ""}</td>
                    <td className={`${td} text-right tabular-nums text-cx-bad`}>{r.hours_late} h</td>
                  </tr>
                ))}
              </Table>
            ) : <Empty>Every request has had a first response in time.</Empty>}
          </Section>
          <Section flush title="Rules">
            {rows.length ? (
              <Table head={[{ label: "Kind of work" }, { label: "Priority" }, { label: "Respond within", right: true }, { label: "Fix within", right: true }, { label: "" }]}>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td className={td}>{r.category === "any" ? "Any" : catLabel(r.category)}</td><td className={td}>{prioLabel(r.priority)}</td>
                    <td className={`${td} text-right tabular-nums`}>{r.respond_hours ? `${r.respond_hours} h` : ""}</td>
                    <td className={`${td} text-right tabular-nums`}>{r.resolve_hours} h</td>
                    <td className={`${td} text-right`}>{canEdit && <ActionForm action={deleteSla}><input type="hidden" name="id" value={r.id} /><Submit className={btnQuiet} pending="Removing">Remove</Submit></ActionForm>}</td>
                  </tr>
                ))}
              </Table>
            ) : <Empty>No rules yet; the defaults apply.</Empty>}
          </Section>
          <Section title="Defaults"><p className="text-[13.5px] text-cx-text-2">{DEFAULTS.map(([p, h]) => `${prioLabel(p)}: ${h} hours`).join(" · ")}</p></Section>
        </div>
        {canEdit && (
          <Section title="Add or change a rule">
            <ActionForm action={saveSla} className="space-y-3" reset>
              <div><label htmlFor="category" className={labelCls}>Kind of work</label><select id="category" name="category" className={inputCls}><option value="any">Any</option>{CATEGORIES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
              <div><label htmlFor="priority" className={labelCls}>Priority</label><select required id="priority" name="priority" defaultValue="normal" className={inputCls}>{PRIORITIES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
              <div className="grid grid-cols-2 gap-2">
                <div><label htmlFor="respond" className={labelCls}>Respond (hours)</label><input id="respond" name="respond" inputMode="decimal" className={inputCls} /></div>
                <div><label htmlFor="hours" className={labelCls}>Fix (hours)</label><input id="hours" name="hours" inputMode="decimal" required className={inputCls} /></div>
              </div>
              <Submit className={`${btnPrimary} w-full`} pending="Saving">Save</Submit>
            </ActionForm>
          </Section>
        )}
      </div>
    </>
  );
}
