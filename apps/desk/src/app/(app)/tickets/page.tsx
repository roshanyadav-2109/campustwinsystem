import Link from "next/link";
import { redirect } from "next/navigation";
import { requireSetUp } from "@/lib/context";
import { loose } from "@/lib/loose";
import { lookups, counts } from "@/lib/queue";
import { normalizeRef } from "@/lib/refs";
import { PageHeader, Section, inputBase, btnGhost, btnPrimary } from "@/components/ui";
import { TicketTable, ROW_COLS, type Row } from "@/components/ticket-table";
import { STATUS_LABEL } from "@/lib/format";
import { cookies } from "next/headers";
import { isView, applyView, orderView } from "@/lib/views";
import { BulkBar, AutoApply, RememberView, ListKeys } from "@/components/queue-tools";
import { bulkRequests } from "./actions";

export const metadata = { title: "Requests" };
const PAGE = 25;
type SP = { view?: string; q?: string; status?: string; team?: string; type?: string; who?: string; priority?: string; page?: string };

const VIEWS: { key: string; label: string; n?: keyof Awaited<ReturnType<typeof counts>> }[] = [
  { key: "mine", label: "Assigned to me", n: "mine" }, { key: "myteams", label: "My teams, unassigned", n: "my_teams" }, { key: "unassigned", label: "Unassigned", n: "unassigned" },
  { key: "replied", label: "Requester replied", n: "replied" }, { key: "overdue", label: "Overdue", n: "overdue" }, { key: "waiting", label: "Waiting on requester", n: "waiting" },
  { key: "hold", label: "On hold", n: "on_hold" }, { key: "open", label: "All open", n: "all_open" }, { key: "recent", label: "Resolved lately", n: "resolved_recent" }, { key: "all", label: "Everything" },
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
  const filt = `${inputBase} h-8 w-auto`;

  return (
    <div>
      <PageHeader title="Requests" sub={ctx.org.name}>{ctx.canWork && <Link href="/tickets/new" className={btnPrimary}>Log a request</Link>}</PageHeader>
      <div className="grid items-start gap-4 lg:grid-cols-[210px_minmax(0,1fr)]">
        <nav aria-label="Queues" className="flex gap-1 overflow-x-auto lg:block lg:space-y-0.5">
          {VIEWS.map((v) => (
            <Link key={v.key} href={href({ view: v.key, page: "1" })} aria-current={view === v.key ? "page" : undefined}
              className={`flex shrink-0 items-center justify-between gap-3 rounded-md px-3 py-1.5 text-[13.5px] ${view === v.key ? "bg-cx-raised font-medium text-cx-text" : "text-cx-text-2 hover:bg-cx-raised"}`}>
              <span>{v.label}</span>{v.n && <span className={`tabular-nums ${v.key === "overdue" && c.overdue ? "font-medium text-cx-bad" : "text-cx-muted"}`}>{c[v.n]}</span>}
            </Link>
          ))}
        </nav>
        <div className="min-w-0 space-y-3">
          <form className="flex flex-wrap items-center gap-2">
            <input type="hidden" name="view" value={view} />
            <label htmlFor="q" className="sr-only">Search</label>
            <input id="q" name="q" defaultValue={text} placeholder="Reference, subject, name, email or phone" className={`${inputBase} h-8 w-64`} />
            <select name="status" defaultValue={sp.status ?? ""} aria-label="Status" className={filt}><option value="">Any status</option>{Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
            <select name="priority" defaultValue={sp.priority ?? ""} aria-label="Priority" className={filt}><option value="">Any priority</option><option value="urgent">Urgent</option><option value="high">High</option><option value="normal">Normal</option><option value="low">Low</option></select>
            <select name="team" defaultValue={sp.team ?? ""} aria-label="Team" className={filt}><option value="">Any team</option>{lk.teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
            <select name="type" defaultValue={sp.type ?? ""} aria-label="Type" className={filt}><option value="">Any type</option>{lk.types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
            <select name="who" defaultValue={sp.who ?? ""} aria-label="Assignee" className={filt}><option value="">Anyone</option>{lk.agents.list.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
            <button className={btnGhost}>Search</button>
            <AutoApply />
          </form>
          {!text && <RememberView view={view} />}
          {ctx.canWork && rows.length > 0 && <BulkBar action={bulkRequests} total={rows.length} agents={lk.agents.list.map((a) => ({ id: a.id, name: a.name }))} teams={lk.teams.filter((t) => t.active).map((t) => ({ id: t.id, name: t.name }))} />}
          <Section flush>
            <TicketTable rows={rows} agents={lk.agents.names} types={lk.typeNames} teams={lk.teamNames} empty={text ? "No request matches. Try the reference number, or part of the name, email or phone." : "Nothing here."} select={ctx.canWork} take={ctx.canWork} from={view} />
          </Section>
          {rows.length > 0 && <ListKeys />}
          <div className="flex items-center justify-between text-[13px] text-cx-muted">
            <span>Page {page}</span>
            <span className="flex gap-3">
              {page > 1 && <Link href={href({ page: String(page - 1) })} className="text-cx-link hover:underline">Newer</Link>}
              {all.length > PAGE && <Link href={href({ page: String(page + 1) })} className="text-cx-link hover:underline">Older</Link>}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
