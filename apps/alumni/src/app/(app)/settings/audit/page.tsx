import Link from "next/link";
import { requireOwnerOrAdmin } from "@/lib/context";
import { loose } from "@/lib/loose";
import { PageHeader, Section, Table, td, Empty, inputBase, btnGhost } from "@/components/ui";

export const metadata = { title: "Audit trail" };
export const dynamic = "force-dynamic";

type Ev = {
  id: number; at: string; actor_name: string | null; kind: string; action: string | null; entity: string | null; entity_id: string | null;
  label: string | null; diff: Record<string, [unknown, unknown]> | null; detail: Record<string, unknown> | null; ip: string | null; ua: string | null; device: string | null;
};
const PAGE = 50;
const KINDS: [string, string][] = [["change", "Changes"], ["view", "Views"], ["export", "Exports"], ["approval", "Approvals"], ["billing", "Billing"], ["signup", "Sign-up"], ["refused", "Refused"]];
const when = (ts: string) => new Date(ts).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", second: "2-digit", hour12: true, timeZone: "Asia/Kolkata" });
const show = (v: unknown) => (v === null || v === undefined ? "empty" : typeof v === "object" ? JSON.stringify(v) : String(v));

// The audit trail: every change to alumni records, events, giving and settings, who made it and when, old and new values. Read-only.
export default async function Audit({ searchParams }: { searchParams: Promise<{ kind?: string; entity?: string; q?: string; from?: string; to?: string; p?: string }> }) {
  const ctx = await requireOwnerOrAdmin();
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

  return (
    <div>
      <PageHeader title="Audit trail" keep sub="Every change to alumni records, events, giving and settings, with who and when. It cannot be edited or switched off." />
      <form className="mb-4 flex flex-wrap items-end gap-2" action="/settings/audit">
        <div><label htmlFor="kind" className="mb-1 block text-[12px] text-cx-muted">What</label>
          <select id="kind" name="kind" defaultValue={sp.kind ?? ""} className={inputBase}><option value="">Everything</option>{KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
        <div><label htmlFor="entity" className="mb-1 block text-[12px] text-cx-muted">Record type</label>
          <input id="entity" name="entity" defaultValue={sp.entity ?? ""} placeholder="ticket, message" maxLength={40} className={`${inputBase} w-36`} /></div>
        <div><label htmlFor="q" className="mb-1 block text-[12px] text-cx-muted">Name or number</label>
          <input id="q" name="q" defaultValue={sp.q ?? ""} maxLength={80} className={`${inputBase} w-40`} /></div>
        <div><label htmlFor="from" className="mb-1 block text-[12px] text-cx-muted">From</label><input id="from" name="from" type="date" defaultValue={sp.from ?? ""} className={inputBase} /></div>
        <div><label htmlFor="to" className="mb-1 block text-[12px] text-cx-muted">To</label><input id="to" name="to" type="date" defaultValue={sp.to ?? ""} className={inputBase} /></div>
        <button className={btnGhost}>Show</button>
      </form>
      <Section flush>
        {list.length ? (
          <Table head={[{ label: "When" }, { label: "Who" }, { label: "What" }, { label: "Details" }]}>
            {list.map((e) => (
              <tr key={e.id} className="align-top">
                <td className={`${td} whitespace-nowrap text-[12.5px]`}>{when(e.at)}</td>
                <td className={td}>
                  <span className="text-cx-text">{e.actor_name ?? "System"}</span>
                  <span className="block text-[12px] text-cx-faint">{[e.device, e.ua, e.ip].filter(Boolean).join(" · ")}</span>
                </td>
                <td className={td}>
                  <span className="text-cx-text">{e.action ?? e.kind} {e.entity ?? ""}</span>
                  {e.label && <span className="block text-[12.5px] text-cx-muted">{e.label}{e.entity_id ? ` (${e.entity_id})` : ""}</span>}
                </td>
                <td className={`${td} text-[12.5px]`}>
                  {e.diff ? (
                    <ul className="space-y-0.5">{Object.entries(e.diff).slice(0, 8).map(([k, [o, n]]) => <li key={k}><span className="text-cx-muted">{k}:</span> {show(o)} <span className="text-cx-faint">to</span> {show(n)}</li>)}</ul>
                  ) : e.detail ? <span className="text-cx-muted">{Object.entries(e.detail).map(([k, v]) => `${k}: ${show(v)}`).join(", ")}</span> : null}
                </td>
              </tr>
            ))}
          </Table>
        ) : <Empty>Nothing matches.</Empty>}
      </Section>
      <div className="mt-3 flex gap-2">
        {page > 0 && <Link href={qs(page - 1)} className={btnGhost}>Newer</Link>}
        {more && <Link href={qs(page + 1)} className={btnGhost}>Older</Link>}
      </div>
    </div>
  );
}
