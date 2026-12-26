import Link from "next/link";
import { redirect } from "next/navigation";
import { requireSetUp } from "@/lib/context";
import { loose } from "@/lib/loose";
import { lookups, counts } from "@/lib/queue";
import { normalizeRef } from "@/lib/refs";
import { PageHeader, Section, inputBase, linkCls, btnPrimary } from "@/components/ui";
import { Tabs } from "@/components/tabs";
import { TicketTable, ROW_COLS, type Row } from "@/components/ticket-table";
import { STATUS_LABEL } from "@/lib/format";
import { cookies } from "next/headers";
import { isView, applyView, orderView } from "@/lib/views";
import { BulkBar, AutoApply, RememberView, ListKeys } from "@/components/queue-tools";
import { bulkRequests } from "./actions";

export const metadata = { title: "Requests" };
const PAGE = 25;
type SP = { view?: string; q?: string; status?: string; team?: string; type?: string; who?: string; priority?: string; page?: string };

const EMPTY: Record<string, string> = { mine: "You have no requests now.", unassigned: "Every open request has someone on it.", overdue: "Nothing is late.", open: "No open requests." };
// The four everyday lists are tabs; the others open from "More", with the pages that belong to requests.
type V = { key: string; label: string; n?: keyof Awaited<ReturnType<typeof counts>> };
const MAIN: V[] = [{ key: "mine", label: "Mine", n: "mine" }, { key: "unassigned", label: "Not taken", n: "unassigned" }, { key: "overdue", label: "Overdue", n: "overdue" }, { key: "open", label: "All open", n: "all_open" }];
const OTHER: V[] = [
  { key: "myteams", label: "Not taken, my teams", n: "my_teams" }, { key: "replied", label: "New reply", n: "replied" }, { key: "waiting", label: "Waiting for their reply", n: "waiting" },
  { key: "hold", label: "On hold", n: "on_hold" }, { key: "recent", label: "Resolved, last 2 days", n: "resolved_recent" }, { key: "all", label: "Everything" },
];

export default async function Tickets({ searchParams }: { searchParams: Promise<SP> }) {
  const ctx = await requireSetUp();
  const sp = await searchParams;
  const text = (sp.q ?? "").trim().slice(0, 80);
  // a search looks through everything unless a view was chosen; with no view, open the one this person used last
  const remembered = (await cookies()).get("desk_view")?.value;
  const view = isView(sp.view) ? sp.view : sp.who === "nobody" ? "unassigned" : text ? "all" : isView(remembered) && !Object.keys(sp).length ? remembered : "open";
  const [lk, c] = await Promise.all([lookups(ctx), counts(ctx)]);
  const db = loose(ctx.db);

  // a reference number is found wherever it sits, whatever view is open
  const ref = text ? normalizeRef(text) : null;
  let q = db.from("ticket").select(ROW_COLS).eq("org_id", ctx.org.id).is("merged_into", null);
  if (!ref) q = applyView(q, view, lk.myTeams, ctx.userId);
  if (sp.status && STATUS_LABEL[sp.status]) q = q.eq("status", sp.status);
  if (sp.priority && ["low", "normal", "high", "urgent"].includes(sp.priority)) q = q.eq("priority", sp.priority);
  if (/^\d+$/.test(sp.team ?? "")) q = q.eq("team_id", Number(sp.team));
  if (/^\d+$/.test(sp.type ?? "")) q = q.eq("type_id", Number(sp.type));
  if (/^[0-9a-f-]{36}$/i.test(sp.who ?? "")) q = q.eq("assignee_id", sp.who);
  if (text) {
    if (ref) q = q.eq("ref", ref);
    else { const t = text.replace(/[%_,()\\"*:]/g, " ").trim(); if (t) q = q.or(`subject.ilike.%${t}%,requester_name.ilike.%${t}%,requester_email.ilike.%${t}%,requester_phone.ilike.%${t}%`); }
  }
  const page = Math.max(1, Number(sp.page) || 1);
  const { data, error } = await orderView(q, view).range((page - 1) * PAGE, page * PAGE);
  if (error) throw new Error("Could not load requests: " + error.message);
  const all = (data ?? []) as Row[];
  const rows = all.slice(0, PAGE);
  if (ref && rows.length === 1) redirect(`/tickets/${rows[0].id}`);
  const href = (over: Partial<SP>) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...sp, ...over })) if (v && !(k === "page" && v === "1")) p.set(k, String(v));
    return `/tickets${p.size ? `?${p}` : ""}`;
  };
  const filt = `${inputBase} h-9 w-auto min-w-0 shrink max-w-[170px] max-sm:max-w-none max-sm:flex-1`;

  const tab = (v: V) => ({ href: href({ view: v.key, page: "1" }), label: v.label, n: v.n ? c[v.n] : undefined, bad: v.key === "overdue" });
  const current = tab([...MAIN, ...OTHER].find((v) => v.key === view)!).href;
  const roles = ctx.hasAny(["owner", "desk_admin", "team_lead", "agent"]);
  const pages = [
    ...(roles || ctx.hasAny(["viewer"]) ? [{ href: "/queues", label: "Work by team" }] : []),
    ...(roles ? [{ href: "/canned", label: "Ready replies" }] : []),
    ...(ctx.canWork ? [{ href: "/mail", label: "Mail to sort" }] : []),
  ];
  const filtered = !!(text || sp.status || sp.priority || sp.team || sp.type || sp.who);

  return (
    <div>
      <PageHeader title="Requests">{ctx.canWork && <Link href="/tickets/new" className={btnPrimary}>Log a request</Link>}</PageHeader>
      <Tabs items={MAIN.map(tab)} more={[OTHER.map(tab), pages]} current={current} />
      <div className="space-y-3">
        <form className="flex items-center gap-2 max-sm:flex-wrap">
          <input type="hidden" name="view" value={view} />
          <label htmlFor="q" className="sr-only">Search</label>
          <input id="q" name="q" type="search" defaultValue={text} placeholder="Number, subject, name, email or phone" className={`${inputBase} h-9 min-w-0 flex-1 max-sm:basis-full`} />
          <select name="status" defaultValue={sp.status ?? ""} aria-label="Status" className={filt}><option value="">Any status</option>{Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          <select name="priority" defaultValue={sp.priority ?? ""} aria-label="Priority" className={filt}><option value="">Any priority</option><option value="urgent">Urgent</option><option value="high">High</option><option value="normal">Normal</option><option value="low">Low</option></select>
          <select name="team" defaultValue={sp.team ?? ""} aria-label="Team" className={filt}><option value="">Any team</option>{lk.teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
          <select name="type" defaultValue={sp.type ?? ""} aria-label="Type" className={filt}><option value="">Any type</option>{lk.types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
          <select name="who" defaultValue={sp.who ?? ""} aria-label="Who has it" className={filt}><option value="">Anyone</option>{lk.agents.list.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
          <button className="sr-only">Search</button>
          <AutoApply />
        </form>
        {!text && <RememberView view={view} />}
        {ctx.canWork && rows.length > 0 && <BulkBar action={bulkRequests} total={rows.length} agents={lk.agents.list.map((a) => ({ id: a.id, name: a.name }))} teams={lk.teams.filter((t) => t.active).map((t) => ({ id: t.id, name: t.name }))} />}
        <Section flush>
          <TicketTable rows={rows} agents={lk.agents.names} types={lk.typeNames} teams={lk.teamNames} select={ctx.canWork} take={ctx.canWork} from={view}
            empty={filtered ? <>Nothing matches. <Link href={`/tickets?view=${view}`} className={linkCls}>Clear the search and filters</Link></> : EMPTY[view] ?? "No requests here."} />
        </Section>
        {rows.length > 0 && <ListKeys />}
        {(page > 1 || all.length > PAGE) && (
          <div className="flex items-center justify-between text-[13px] text-cx-muted">
            <span>Page {page}</span>
            <span className="flex gap-3">
              {page > 1 && <Link href={href({ page: String(page - 1) })} className="text-cx-link hover:underline">Previous</Link>}
              {all.length > PAGE && <Link href={href({ page: String(page + 1) })} className="text-cx-link hover:underline">Next</Link>}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
