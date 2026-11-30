import Link from "next/link";
import { requireOwnerOrHead } from "@/lib/context";
import { loose } from "@/lib/loose";
import { Section, Table, td, Empty, inputBase, btnGhost, linkCls } from "@/components/ui";

export const metadata = { title: "Access log" };

const KINDS: [string, string][] = [
  ["", "Everything"], ["change", "Changes"], ["salary_view", "Salary views"], ["refused", "Refused"],
  ["view", "Page views"], ["export", "Exports"], ["signup", "Sign-up"],
];
const KIND_LABEL = Object.fromEntries(KINDS);
const PAGE = 50;

type Ev = {
  id: number; at: string; actor_name: string | null; kind: string; action: string | null; entity: string | null;
  entity_id: string | null; label: string | null; diff: Record<string, [string, string]> | null; detail: Record<string, unknown> | null;
  ip: string | null; ua: string | null; device: string | null;
};

const when = (ts: string) => new Date(ts).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" });

function what(e: Ev): string {
  const noun = (e.entity ?? "").replace(/_/g, " ");
  if (e.kind === "salary_view") return `Viewed salary (${noun}) of ${e.label ?? e.entity_id}`;
  if (e.kind === "refused") return `Was refused salary (${noun}) of ${e.label ?? e.entity_id}`;
  if (e.kind === "export") return `Exported ${noun}${e.detail && "rows" in e.detail && e.detail.rows != null ? ` (${e.detail.rows} rows)` : ""}`;
  if (e.kind === "view") return `Opened ${noun}${e.label ? `: ${e.label}` : ""}`;
  const verb = e.action ? e.action[0].toUpperCase() + e.action.slice(1) : "Changed";
  return `${verb} ${noun}${e.label ? `: ${e.label}` : ""}`;
}

export default async function AccessLog({ searchParams }: { searchParams: Promise<{ kind?: string; q?: string; before?: string }> }) {
  const ctx = await requireOwnerOrHead();
  const sp = await searchParams;
  const kind = KIND_LABEL[sp.kind ?? ""] && sp.kind ? sp.kind : "";
  const q = (sp.q ?? "").trim().slice(0, 60);
  const before = /^\d+$/.test(sp.before ?? "") ? Number(sp.before) : null;

  let query = loose(ctx.db).from("access_event")
    .select("id, at, actor_name, kind, action, entity, entity_id, label, diff, detail, ip, ua, device")
    .eq("org_id", ctx.org.id).order("id", { ascending: false }).limit(PAGE + 1);
  if (kind) query = query.eq("kind", kind);
  if (q) query = query.or(`label.ilike.%${q.replace(/[%,()]/g, " ")}%,actor_name.ilike.%${q.replace(/[%,()]/g, " ")}%`);
  if (before) query = query.lt("id", before);
  const { data } = await query;
  const rows = (data ?? []) as Ev[];
  const more = rows.length > PAGE;
  const shown = rows.slice(0, PAGE);
  const next = more ? `?${new URLSearchParams({ ...(kind ? { kind } : {}), ...(q ? { q } : {}), before: String(shown[shown.length - 1].id) })}` : null;

  return (
    <Section title="Who viewed or changed what" desc="Every change, every look at salary figures, and every refusal. Nobody can edit or delete this log." flush
      right={<form className="flex items-center gap-2" method="get">
        <label htmlFor="al-kind" className="sr-only">Show</label>
        <select id="al-kind" name="kind" defaultValue={kind} className={`${inputBase} w-auto`}>{KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <label htmlFor="al-q" className="sr-only">Search</label>
        <input id="al-q" name="q" defaultValue={q} placeholder="Person or record" className={`${inputBase} w-44`} />
        <button className={btnGhost}>Filter</button>
      </form>}>
      {shown.length ? (
        <Table head={[{ label: "When" }, { label: "Who" }, { label: "What" }, { label: "Details" }]}>
          {shown.map((e) => (
            <tr key={e.id}>
              <td className={`${td} whitespace-nowrap`}>{when(e.at)}</td>
              <td className={td}>{e.actor_name ?? "System"}<span className="block text-[12px] text-cx-faint">{[e.device ? `Computer: ${e.device}` : null, e.ua, e.ip ? `IP ${e.ip}` : null].filter(Boolean).join(" · ")}</span></td>
              <td className={td}><span className="text-cx-text">{what(e)}</span><span className="block text-[12px] text-cx-faint">{KIND_LABEL[e.kind]}</span></td>
              <td className={`${td} text-[12.5px]`}>
                {e.diff ? Object.entries(e.diff).slice(0, 6).map(([k, [from, to]]) => (
                  <span key={k} className="block">{k.replace(/_/g, " ")}: <span className="text-cx-muted">{from || "empty"}</span> to <span className="text-cx-text">{to || "empty"}</span></span>
                )) : ""}
              </td>
            </tr>
          ))}
        </Table>
      ) : <Empty>Nothing matches.</Empty>}
      {next && <p className="border-t border-cx-line px-5 py-3 text-[13px]"><Link href={next} className={linkCls}>Older entries</Link></p>}
    </Section>
  );
}
