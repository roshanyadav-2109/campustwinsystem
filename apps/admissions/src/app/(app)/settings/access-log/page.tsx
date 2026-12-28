import { PhoneLog } from "@/phone/settings/log";
import { onPhone } from "@/phone/on-phone";
import Link from "next/link";
import { requireHead } from "@/lib/context";
import { loose } from "@/lib/loose";
import { ACCESS_KINDS, ACTOR_KIND } from "@/lib/access";
import { Section, Table, td, tdHide, Empty, inputBase, btnGhost, Facts } from "@/components/ui";
import { FilterBox, Filters, SearchBox } from "@/components/dash/filter-box";
import { Face } from "@/components/dash/marks";

export const metadata = { title: "Access log" };
export const dynamic = "force-dynamic";

type Ev = { id: number; at: string; actor_name: string | null; actor_kind: string; action: string; entity: string; entity_id: string | null; label: string | null; ip: string | null; ua: string | null; device: string | null };
const PAGE = 50;
const day = (ts: string) => new Date(ts).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
const time = (ts: string) => new Date(ts).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" });
const ACTIONS: [string, string][] = ACCESS_KINDS;
const when = (ts: string) => new Date(ts).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" });

// Who was shown an applicant's contact details, downloaded a document, or exported data, and when. Read-only.
export default async function AccessLog({ searchParams }: { searchParams: Promise<{ action?: string; q?: string; from?: string; to?: string; p?: string }> }) {
  const ctx = await requireHead();
  const sp = await searchParams;
  const page = Math.max(0, Number(sp.p ?? 0) || 0);
  let q = loose(ctx.db).from("access_event").select("id, at, actor_name, actor_kind, action, entity, entity_id, label, ip, ua, device").eq("org_id", ctx.org.id);
  if (sp.action && ACTIONS.some(([k]) => k === sp.action)) q = q.eq("action", sp.action);
  if (sp.q && sp.q.length <= 80) q = q.ilike("label", `%${sp.q.replace(/[%,]/g, "")}%`);
  if (sp.from && /^\d{4}-\d{2}-\d{2}$/.test(sp.from)) q = q.gte("at", sp.from + "T00:00:00+05:30");
  if (sp.to && /^\d{4}-\d{2}-\d{2}$/.test(sp.to)) q = q.lt("at", new Date(Date.parse(sp.to + "T00:00:00+05:30") + 86400000).toISOString());
  const { data } = await q.order("at", { ascending: false }).order("id", { ascending: false }).range(page * PAGE, page * PAGE + PAGE);
  const rows = (data ?? []) as Ev[];
  const list = rows.slice(0, PAGE);
  const qs = (n: number) => {
    const u = new URLSearchParams();
    for (const k of ["action", "q", "from", "to"] as const) if (sp[k]) u.set(k, sp[k]!);
    if (n) u.set("p", String(n));
    const s = u.toString();
    return "/settings/access-log" + (s ? "?" + s : "");
  };
  const what = (e: Ev) => `${ACTIONS.find(([k]) => k === e.action)?.[1] ?? e.action} ${e.entity}`;
  const kept = (["action", "q"] as const).filter((k) => sp[k]);
  const phone = await onPhone();
  const name = (e: Ev) => e.actor_name ?? (e.actor_kind === "system" ? "The system" : "Unknown");
  return (
    <div>
      <Filters>
        <SearchBox placeholder="Reference" />
        <FilterBox name="action" label="What" icon="pulse" value={sp.action ?? ""} options={[["", "Everything"], ...ACTIONS]} />
        <form className="col-span-2 flex flex-wrap items-center gap-2.5" action="/settings/access-log">
          {kept.map((k) => <input key={k} type="hidden" name={k} value={sp[k]} />)}
          <label className="flex items-center gap-2 text-[13px] text-cx-text-2">From<input name="from" type="date" defaultValue={sp.from ?? ""} className={`${inputBase} w-[140px]`} /></label>
          <label className="flex items-center gap-2 text-[13px] text-cx-text-2">To<input name="to" type="date" defaultValue={sp.to ?? ""} className={`${inputBase} w-[140px]`} /></label>
          <button className={btnGhost}>Show</button>
        </form>
      </Filters>
      {phone && list.length ? <PhoneLog rows={list.map((e) => ({ id: e.id, who: name(e), what: what(e), label: e.label, day: day(e.at), time: time(e.at), sheet: <Facts rows={[["What", what(e)], ["About", e.label ? `${e.label}${e.entity_id ? ` (${e.entity_id})` : ""}` : "Not noted"], ["When", when(e.at)], ["Device", [e.device, e.ua].filter(Boolean).join(", ") || "Not noted"], ["IP", e.ip ?? "Not noted"]]} /> }))} /> : (
      <Section className="pt-4" flush>
        {list.length ? (
          <Table head={[{ label: "Who" }, { label: "What" }, { label: "Where from", hide: true }, { label: "When", right: true, hide: true }]}>
            {list.map((e) => {
              const who = name(e);
              return (
                <tr key={e.id}>
                  <td className={td}><span className="flex items-center gap-2.5"><Face name={who} size={30} /><span className="min-w-0 font-medium">{who}{ACTOR_KIND[e.actor_kind] ?? ""}</span></span></td>
                  <td className={td}>{what(e)}{e.label && <span className="block text-[12.5px] text-cx-muted">{e.label}{e.entity_id ? ` (${e.entity_id})` : ""}</span>}<span className="block text-[12px] text-cx-muted md:hidden">{when(e.at)}</span></td>
                  <td className={`${tdHide} text-[12px] text-cx-muted`}><span className="block max-w-[320px] truncate" title={e.ua ?? undefined}>{[e.device, e.ua].filter(Boolean).join(", ")}</span><span className="block">{e.ip}</span></td>
                  <td className={`${tdHide} whitespace-nowrap text-right text-[12.5px]`}>{when(e.at)}</td>
                </tr>
              );
            })}
          </Table>
        ) : <Empty>Nothing logged yet</Empty>}
      </Section>
      )}
      <div className="mt-3 flex justify-end gap-2">
        {page > 0 && <Link href={qs(page - 1)} className={btnGhost}>Newer</Link>}
        {rows.length > PAGE && <Link href={qs(page + 1)} className={btnGhost}>Older</Link>}
      </div>
    </div>
  );
}
