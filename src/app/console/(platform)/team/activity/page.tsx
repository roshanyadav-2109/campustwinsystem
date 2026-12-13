import { requirePerm } from "@/lib/support";
import { activity, when } from "@/lib/console-team";
import { roleNames } from "@/lib/console-roles";
import { ZoneHeader } from "@/components/console/table";
import { Section, inputCls, labelCls, btnPrimary } from "@/components/console/ui";

export const metadata = { title: "Activity log" };

const AREAS = ["team", "institutions", "billing", "accounts", "links", "tickets", "closures", "sales", "settings"];

// Every console action by every member (1001, 1002): who, what, on what, when, from which IP and device. Owner and Admin.
export default async function ActivityPage({ searchParams }: { searchParams: Promise<{ q?: string; area?: string; actor?: string; from?: string; to?: string }> }) {
  const u = await requirePerm("activity");
  const sp = await searchParams;
  const r = await activity(u.email, sp);
  const rows = r.rows ?? [];
  return (
    <div className="space-y-4">
      <ZoneHeader title="Activity log" sub="Kept for good. Refused attempts are shown too." />
      <Section>
        <form className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[2fr_1fr_1.5fr_1fr_1fr_auto] lg:items-end">
          <div><label className={labelCls} htmlFor="a-q">Search</label><input id="a-q" name="q" defaultValue={sp.q ?? ""} className={inputCls} placeholder="Action, target or person" /></div>
          <div><label className={labelCls} htmlFor="a-area">Area</label>
            <select id="a-area" name="area" defaultValue={sp.area ?? ""} className={inputCls}><option value="">All</option>{AREAS.map((a) => <option key={a} value={a}>{a[0].toUpperCase() + a.slice(1)}</option>)}</select></div>
          <div><label className={labelCls} htmlFor="a-actor">Person&apos;s email</label><input id="a-actor" name="actor" type="email" defaultValue={sp.actor ?? ""} className={inputCls} /></div>
          <div><label className={labelCls} htmlFor="a-from">From</label><input id="a-from" name="from" type="date" defaultValue={sp.from ?? ""} className={inputCls} /></div>
          <div><label className={labelCls} htmlFor="a-to">To</label><input id="a-to" name="to" type="date" defaultValue={sp.to ?? ""} className={inputCls} /></div>
          <button className={btnPrimary}>Search</button>
        </form>
      </Section>
      <Section title={`${rows.length}${rows.length >= 300 ? "+" : ""} entries`} flush>
        {rows.length === 0 ? <p className="px-5 py-5 text-[13px] text-cx-muted">Nothing matches.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead className="border-b border-cx-line bg-cx-raised/60">
                <tr>{["When", "Who", "Area", "What", "On", "IP and device"].map((h) => <th key={h} className="h-10 whitespace-nowrap px-3 text-left font-medium text-cx-text-2 first:pl-5 last:pr-5">{h}</th>)}</tr>
              </thead>
              <tbody className="divide-y divide-cx-line">
                {rows.map((a, i) => (
                  <tr key={i} className={a.ok ? "" : "bg-cx-raised/40"}>
                    <td className="whitespace-nowrap px-3 py-2 pl-5 text-cx-text-2">{when(a.at)}</td>
                    <td className="px-3 py-2"><span className="block text-cx-text">{a.name ?? a.by}</span><span className="block text-[12px] text-cx-muted">{a.roles.length ? roleNames(a.roles) : a.by}</span></td>
                    <td className="px-3 py-2 text-cx-text-2">{a.area}</td>
                    <td className="px-3 py-2 text-cx-text">{a.action}</td>
                    <td className="max-w-[260px] truncate px-3 py-2 text-cx-text-2" title={a.target ?? ""}>{a.target}</td>
                    <td className="px-3 py-2 pr-5 text-[12px] text-cx-muted">{[a.ip, a.device].filter(Boolean).join(" · ")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>
    </div>
  );
}
