import Link from "next/link";
import { requireOwnerOrAdmin } from "@/lib/context";
import { loose } from "@/lib/loose";
import { Section, Table, td, Empty, inputBase, btnGhost } from "@/components/ui";

export const metadata = { title: "Access log" };
export const dynamic = "force-dynamic";

type Ev = { id: number; at: string; actor_name: string | null; actor_kind: string; action: string; entity: string; entity_id: string | null; label: string | null; reason: string | null; ip: string | null; ua: string | null; device: string | null };
const PAGE = 50;
const ACTIONS: [string, string][] = [["view", "Viewed"], ["download", "Downloaded"], ["export", "Exported"], ["print", "Printed"], ["search", "Searched"], ["add_case_member", "Added to a case"], ["break_glass", "Emergency access"]];
const when = (ts: string) => new Date(ts).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" });

// Who looked at confidential cases, downloaded files or exported data, and when. Read-only, cannot be edited.
export default async function AccessLog({ searchParams }: { searchParams: Promise<{ action?: string; q?: string; from?: string; to?: string; p?: string }> }) {
  const ctx = await requireOwnerOrAdmin();
  const sp = await searchParams;
  const page = Math.max(0, Number(sp.p ?? 0) || 0);
  let q = loose(ctx.db).from("access_event").select("id, at, actor_name, actor_kind, action, entity, entity_id, label, reason, ip, ua, device").eq("org_id", ctx.org.id);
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
  return (
    <div>
      <form className="mb-4 flex flex-wrap items-end gap-2" action="/settings/access-log">
        <div><label htmlFor="action" className="mb-1 block text-[12px] text-cx-muted">What</label>
          <select id="action" name="action" defaultValue={sp.action ?? ""} className={inputBase}><option value="">Everything</option>{ACTIONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
        <div><label htmlFor="q" className="mb-1 block text-[12px] text-cx-muted">Reference</label><input id="q" name="q" defaultValue={sp.q ?? ""} maxLength={80} className={`${inputBase} w-40`} /></div>
        <div><label htmlFor="from" className="mb-1 block text-[12px] text-cx-muted">From</label><input id="from" name="from" type="date" defaultValue={sp.from ?? ""} className={inputBase} /></div>
        <div><label htmlFor="to" className="mb-1 block text-[12px] text-cx-muted">To</label><input id="to" name="to" type="date" defaultValue={sp.to ?? ""} className={inputBase} /></div>
        <button className={btnGhost}>Show</button>
      </form>
      <Section desc="Every time a confidential case, an attachment or an export was opened. Eternity staff opening a case for support also appear here." flush>
        {list.length ? (
          <Table head={[{ label: "When" }, { label: "Who" }, { label: "What" }, { label: "Reason" }]}>
            {list.map((e) => (
              <tr key={e.id} className="align-top">
                <td className={`${td} whitespace-nowrap text-[12.5px]`}>{when(e.at)}</td>
                <td className={td}>
                  <span className="text-cx-text">{e.actor_name ?? (e.actor_kind === "system" ? "Requester or system" : "Unknown")}{e.actor_kind === "platform" ? " (Eternity staff)" : ""}</span>
                  <span className="block text-[12px] text-cx-faint">{[e.device, e.ua, e.ip].filter(Boolean).join(" · ")}</span>
                </td>
                <td className={td}><span className="text-cx-text">{ACTIONS.find(([k]) => k === e.action)?.[1] ?? e.action} {e.entity}</span>{e.label && <span className="block text-[12.5px] text-cx-muted">{e.label}{e.entity_id ? ` (${e.entity_id})` : ""}</span>}</td>
                <td className={`${td} text-[12.5px]`}>{e.reason ?? ""}</td>
              </tr>
            ))}
          </Table>
        ) : <Empty>Nothing logged yet.</Empty>}
      </Section>
      <div className="mt-3 flex gap-2">
        {page > 0 && <Link href={qs(page - 1)} className={btnGhost}>Newer</Link>}
        {rows.length > PAGE && <Link href={qs(page + 1)} className={btnGhost}>Older</Link>}
      </div>
    </div>
  );
}
