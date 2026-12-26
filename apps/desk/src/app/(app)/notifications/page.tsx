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

type N = { id: number; ticket_id: number | null; file_id: number | null; task_id: number | null; meeting_id: number | null; kind: string; created_at: string; read_at: string | null };

export default async function Notifications() {
  const ctx = await getCtx();
  const l = loose(ctx.db);
  const { data } = await l.from("notification").select("id, ticket_id, file_id, task_id, meeting_id, kind, created_at, read_at").eq("org_id", ctx.org.id).eq("user_id", ctx.userId).order("created_at", { ascending: false }).limit(100);
  const rows = (data ?? []) as N[];
  const ids = [...new Set(rows.map((r) => r.ticket_id).filter((x): x is number => x !== null))];
  const fileIds = [...new Set(rows.map((r) => r.file_id).filter((x): x is number => x !== null))];
  const taskIds = [...new Set(rows.map((r) => r.task_id).filter((x): x is number => x !== null))];
  const meetingIds = [...new Set(rows.map((r) => r.meeting_id).filter((x): x is number => x !== null))];
  const [{ data: ts }, { data: fs }, { data: ks }, { data: mg }] = await Promise.all([
    ids.length ? l.from("ticket").select("id, ref, subject").in("id", ids) : Promise.resolve({ data: [] }),
    fileIds.length ? l.from("eo_file").select("id, file_no, subject").in("id", fileIds) : Promise.resolve({ data: [] }),
    taskIds.length ? l.from("task").select("id, title").in("id", taskIds) : Promise.resolve({ data: [] }),
    meetingIds.length ? l.from("meeting").select("id, title").in("id", meetingIds) : Promise.resolve({ data: [] }),
  ]);
  const files = new Map(((fs ?? []) as { id: number; file_no: string; subject: string }[]).map((x) => [x.id, x]));
  const tasks = new Map(((ks ?? []) as { id: number; title: string }[]).map((x) => [x.id, x]));
  const meetings = new Map(((mg ?? []) as { id: number; title: string }[]).map((x) => [x.id, x]));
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
              const fl = r.file_id ? files.get(r.file_id) : null;
              const tk = r.task_id ? tasks.get(r.task_id) : null;
              const mt = r.meeting_id ? meetings.get(r.meeting_id) : null;
              return (
                <li key={r.id} className="flex items-start justify-between gap-3 px-5 py-3">
                  <div className="min-w-0">
                    <p className={`text-[14px] ${r.read_at ? "text-cx-text-2" : "font-medium text-cx-text"}`}>{notificationText(r.kind)}</p>
                    {x ? <Link href={`/tickets/${x.id}`} className={`${linkCls} block truncate text-[13.5px]`}>{x.ref}: {x.subject}</Link> : r.ticket_id ? <span className="text-[13px] text-cx-muted">A request you cannot open</span> : null}
                    {fl ? <Link href={`/files/${fl.id}`} className={`${linkCls} block truncate text-[13.5px]`}>{fl.file_no}: {fl.subject}</Link> : r.file_id ? <span className="text-[13px] text-cx-muted">A file you cannot open</span> : null}
                    {tk ? <Link href={`/tasks/${tk.id}`} className={`${linkCls} block truncate text-[13.5px]`}>{tk.title}</Link> : r.task_id ? <span className="text-[13px] text-cx-muted">A task you cannot open</span> : null}
                    {mt ? <Link href={`/meetings/${mt.id}`} className={`${linkCls} block truncate text-[13.5px]`}>{mt.title}</Link> : r.meeting_id ? <span className="text-[13px] text-cx-muted">A meeting you cannot open</span> : null}
                    <p className="text-[12.5px] text-cx-muted">{fmtWhen(r.created_at)}</p>
                  </div>
                  {!r.read_at && <ActionForm action={markRead}><input type="hidden" name="id" value={r.id} /><Submit className={btnQuiet}>Mark read</Submit></ActionForm>}
                </li>
              );
            })}
          </ul>
        ) : <Empty>Nothing yet. Late requests, files sent to you and task reminders will appear here.</Empty>}
      </Section>
    </div>
  );
}
