import { PhoneLog } from "@/phone/settings/log";
import { onPhone } from "@/phone/on-phone";
import Link from "next/link";
import { requireHead } from "@/lib/context";
import { loose } from "@/lib/loose";
import { Section, Table, td, tdHide, Empty, inputBase, btnGhost, Facts } from "@/components/ui";
import { FilterBox, Filters, SearchBox } from "@/components/dash/filter-box";
import { Face } from "@/components/dash/marks";

export const metadata = { title: "Audit trail" };
export const dynamic = "force-dynamic";

type Ev = {
  id: number; at: string; actor_name: string | null; kind: string; action: string | null; entity: string | null; entity_id: string | null;
  label: string | null; diff: Record<string, [unknown, unknown]> | null; detail: Record<string, unknown> | null; ip: string | null; ua: string | null; device: string | null;
};
const PAGE = 50;
const day = (ts: string) => new Date(ts).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
const time = (ts: string) => new Date(ts).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" });
const KINDS: [string, string][] = [["change", "Changes"], ["view", "Views"], ["export", "Exports"], ["approval", "Approvals"], ["billing", "Billing"], ["signup", "Sign-up"], ["refused", "Refused"]];
const when = (ts: string) => new Date(ts).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", second: "2-digit", hour12: true, timeZone: "Asia/Kolkata" });
const show = (v: unknown) => (v === null || v === undefined ? "empty" : typeof v === "object" ? JSON.stringify(v) : String(v));

// The audit trail: every change to enquiries, programmes, sources, roles and settings, who made it and when, old and new values. Read-only.
export default async function Audit({ searchParams }: { searchParams: Promise<{ kind?: string; entity?: string; q?: string; from?: string; to?: string; p?: string }> }) {
  const ctx = await requireHead();
  const sp = await searchParams;
  const page = Math.max(0, Number(sp.p ?? 0) || 0);
  const db = loose(ctx.db);
  let q = db.from("audit_event").select("id, at, actor_name, kind, action, entity, entity_id, label, diff, detail, ip, ua, device").eq("org_id", ctx.org.id);
  if (sp.kind && KINDS.some(([k]) => k === sp.kind)) q = q.eq("kind", sp.kind);
  if (sp.entity && /^[a-z_]{1,40}$/.test(sp.entity)) q = q.eq("entity", sp.entity);
  if (sp.q && sp.q.length <= 80) q = q.ilike("label", `%${sp.q.replace(/[%,]/g, "")}%`);
  if (sp.from && /^\d{4}-\d{2}-\d{2}$/.test(sp.from)) q = q.gte("at", sp.from + "T00:00:00+05:30");
  if (sp.to && /^\d{4}-\d{2}-\d{2}$/.test(sp.to)) q = q.lt("at", new Date(Date.parse(sp.to + "T00:00:00+05:30") + 86400000).toISOString());
  const { data } = await q.order("at", { ascending: false }).order("id", { ascending: false }).range(page * PAGE, page * PAGE + PAGE);
  const rows = ((data ?? []) as Ev[]);
  const more = rows.length > PAGE;
  const list = rows.slice(0, PAGE);
  const qs = (n: number) => {
    const u = new URLSearchParams();
    for (const k of ["kind", "entity", "q", "from", "to"] as const) if (sp[k]) u.set(k, sp[k]!);
    if (n) u.set("p", String(n));
    const s = u.toString();
    return "/settings/audit" + (s ? "?" + s : "");
  };

  const changes = (e: Ev) => e.diff ? (
    <ul className="space-y-0.5 break-all">{Object.entries(e.diff).slice(0, 8).map(([k, [o, n]]) => <li key={k}><span className="text-cx-muted">{k}:</span> {show(o)} <span className="text-cx-faint">to</span> {show(n)}</li>)}</ul>
  ) : e.detail ? <span className="break-all text-cx-muted">{Object.entries(e.detail).map(([k, v]) => `${k}: ${show(v)}`).join(", ")}</span> : null;
  const kept = (["kind", "entity", "q"] as const).filter((k) => sp[k]);

  const phone = await onPhone();
  return (
    <div>
      <Filters>
        <SearchBox placeholder="Name or number" />
        <SearchBox name="entity" placeholder="Record type, like ticket" />
        <FilterBox name="kind" label="What" icon="pulse" value={sp.kind ?? ""} options={[["", "Everything"], ...KINDS]} />
        <form className="col-span-2 flex flex-wrap items-center gap-2.5" action="/settings/audit">
          {kept.map((k) => <input key={k} type="hidden" name={k} value={sp[k]} />)}
          <label className="flex items-center gap-2 text-[13px] text-cx-text-2">From<input name="from" type="date" defaultValue={sp.from ?? ""} className={`${inputBase} w-[140px]`} /></label>
          <label className="flex items-center gap-2 text-[13px] text-cx-text-2">To<input name="to" type="date" defaultValue={sp.to ?? ""} className={`${inputBase} w-[140px]`} /></label>
          <button className={btnGhost}>Show</button>
        </form>
      </Filters>
      {phone && list.length ? <PhoneLog rows={list.map((e) => ({ id: e.id, who: e.actor_name ?? "System", what: `${e.action ?? e.kind} ${e.entity ?? ""}`, label: e.label, day: day(e.at), time: time(e.at), sheet: (
          <div className="space-y-4 text-[13px]">
            <Facts rows={[["What", `${e.action ?? e.kind} ${e.entity ?? ""}`], ["About", e.label ? `${e.label}${e.entity_id ? ` (${e.entity_id})` : ""}` : "Not noted"], ["When", when(e.at)], ["Device", [e.device, e.ua].filter(Boolean).join(", ") || "Not noted"], ["IP", e.ip ?? "Not noted"]]} />
            {changes(e)}
          </div>
        ) }))} /> : (
      <Section className="pt-4" flush>
        {list.length ? (
          <Table head={[{ label: "Who" }, { label: "What" }, { label: "Changes", hide: true }, { label: "When", right: true, hide: true }]}>
            {list.map((e) => {
              const who = e.actor_name ?? "System";
              return (
                <tr key={e.id} className="align-top">
                  <td className={td}>
                    <span className="flex items-center gap-2.5"><Face name={who} size={30} /><span className="min-w-0"><span className="block font-medium">{who}</span><span className="hidden max-w-[220px] truncate text-[12px] text-cx-muted md:block" title={e.ua ?? undefined}>{[e.device, e.ua].filter(Boolean).join(", ")}</span><span className="hidden text-[12px] text-cx-muted md:block">{e.ip}</span></span></span>
                  </td>
                  <td className={td}>
                    {e.action ?? e.kind} {e.entity ?? ""}
                    {e.label && <span className="block text-[12.5px] text-cx-muted">{e.label}{e.entity_id ? ` (${e.entity_id})` : ""}</span>}
                    <span className="block text-[12px] text-cx-muted md:hidden">{when(e.at)}</span>
                  </td>
                  <td className={`${tdHide} text-[12.5px]`}>{changes(e)}</td>
                  <td className={`${tdHide} whitespace-nowrap text-right text-[12.5px]`}>{when(e.at)}</td>
                </tr>
              );
            })}
          </Table>
        ) : <Empty>Nothing matches</Empty>}
      </Section>
      )}
      <div className="mt-3 flex justify-end gap-2">
        {page > 0 && <Link href={qs(page - 1)} className={btnGhost}>Newer</Link>}
        {more && <Link href={qs(page + 1)} className={btnGhost}>Older</Link>}
      </div>
    </div>
  );
}
