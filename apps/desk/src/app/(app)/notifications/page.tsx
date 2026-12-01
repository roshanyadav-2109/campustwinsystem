import Link from "next/link";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtWhen } from "@/lib/format";
import { notificationText } from "@/lib/sla";
import { PageHeader, Section, Empty, btnGhost, btnQuiet, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { markRead } from "./actions";

export const metadata = { title: "Notifications" };
export const dynamic = "force-dynamic";

type N = { id: number; ticket_id: number | null; kind: string; created_at: string; read_at: string | null };

export default async function Notifications() {
  const ctx = await getCtx();
  const l = loose(ctx.db);
  const { data } = await l.from("notification").select("id, ticket_id, kind, created_at, read_at").eq("org_id", ctx.org.id).eq("user_id", ctx.userId).order("created_at", { ascending: false }).limit(100);
  const rows = (data ?? []) as N[];
  const ids = [...new Set(rows.map((r) => r.ticket_id).filter((x): x is number => x !== null))];
  const { data: ts } = ids.length ? await l.from("ticket").select("id, ref, subject").in("id", ids) : { data: [] };
  const t = new Map(((ts ?? []) as { id: number; ref: string; subject: string }[]).map((x) => [x.id, x]));
  const unread = rows.filter((r) => !r.read_at).length;
  return (
    <div>
      <PageHeader title="Notifications" sub={unread ? `${unread} unread` : "You are up to date"}>
        {unread > 0 && <ActionForm action={markRead}><Submit className={btnGhost}>Mark all as read</Submit></ActionForm>}
      </PageHeader>
      <Section flush>
        {rows.length ? (
          <ul className="divide-y divide-cx-line">
            {rows.map((r) => {
              const x = r.ticket_id ? t.get(r.ticket_id) : null;
              return (
                <li key={r.id} className="flex items-start justify-between gap-3 px-5 py-3">
                  <div className="min-w-0">
                    <p className={`text-[14px] ${r.read_at ? "text-cx-text-2" : "font-medium text-cx-text"}`}>{notificationText(r.kind)}</p>
                    {x ? <Link href={`/tickets/${x.id}`} className={`${linkCls} block truncate text-[13.5px]`}>{x.ref}: {x.subject}</Link> : r.ticket_id ? <span className="text-[13px] text-cx-muted">A request you cannot open</span> : null}
                    <p className="text-[12.5px] text-cx-muted">{fmtWhen(r.created_at)}</p>
                  </div>
                  {!r.read_at && <ActionForm action={markRead}><input type="hidden" name="id" value={r.id} /><Submit className={btnQuiet}>Mark read</Submit></ActionForm>}
                </li>
              );
            })}
          </ul>
        ) : <Empty>Nothing yet. Late requests and escalations will appear here.</Empty>}
      </Section>
    </div>
  );
}
