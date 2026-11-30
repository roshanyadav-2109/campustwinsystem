import Link from "next/link";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { PageHeader, Section, Empty, btnGhost, btnPrimary } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { markAllRead, savePrefs } from "./actions";

export const metadata = { title: "Notifications" };
export const dynamic = "force-dynamic";

type Row = { id: number; kind: string; title: string; body: string | null; link: string | null; created_at: string; read_at: string | null };
type Pref = { kind: string; label: string; in_app: boolean; email: boolean; whatsapp: boolean };

const when = (ts: string) => new Date(ts).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" });

export default async function Notifications() {
  const ctx = await getCtx();
  const db = loose(ctx.db);
  const [list, prefs] = await Promise.all([
    db.rpc("my_notifications", { p_org: ctx.org.id, p_limit: 50 }),
    db.rpc("my_notification_prefs", { p_org: ctx.org.id }),
  ]);
  const rows = (list.data ?? []) as Row[];
  const p = (prefs.data ?? []) as Pref[];
  const unread = rows.filter((r) => !r.read_at).length;
  const canDeliver = ctx.isOwner || ctx.isHrHead;

  return (
    <div className="max-w-[860px] space-y-4">
      <PageHeader title="Notifications" sub={unread ? `${unread} unread` : "You are up to date"}>
        {canDeliver && <Link href="/notifications/delivery" className={btnGhost}>Email and WhatsApp</Link>}
        {unread > 0 && <ActionForm action={markAllRead}><Submit className={btnGhost} pending="Marking">Mark all as read</Submit></ActionForm>}
      </PageHeader>

      <Section flush>
        {rows.length ? (
          <ul className="divide-y divide-cx-line">
            {rows.map((r) => (
              <li key={r.id}>
                {/* a plain link: opening a notice marks it read, so it must never be prefetched */}
                <a href={`/notifications/go/${r.id}`} className="flex items-start gap-3 px-5 py-3 hover:bg-cx-raised">
                  <span aria-hidden className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${r.read_at ? "bg-transparent" : "bg-cx-text"}`} />
                  <span className="min-w-0 flex-1">
                    <span className={`block text-[14px] ${r.read_at ? "text-cx-text-2" : "font-medium text-cx-text"}`}>{r.title}</span>
                    {r.body && <span className="block text-[13px] text-cx-muted">{r.body}</span>}
                  </span>
                  <span className="shrink-0 text-[12.5px] text-cx-faint">{when(r.created_at)}</span>
                </a>
              </li>
            ))}
          </ul>
        ) : <Empty>Nothing yet. Requests, decisions, payslips and reminders will show here.</Empty>}
      </Section>

      <Section title="What you hear about" desc="Email and WhatsApp reach you only once your organisation switches a provider on and has your address on record.">
        <ActionForm action={savePrefs}>
          <div className="overflow-x-auto">
            <table className="w-full text-[13.5px]">
              <thead>
                <tr className="text-left text-[12.5px] text-cx-muted">
                  <th scope="col" className="py-2 pr-4 font-medium">Notice</th>
                  <th scope="col" className="px-3 py-2 font-medium">In the bell</th>
                  <th scope="col" className="px-3 py-2 font-medium">Email</th>
                  <th scope="col" className="px-3 py-2 font-medium">WhatsApp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-cx-line">
                {p.map((k) => (
                  <tr key={k.kind}>
                    <td className="py-2.5 pr-4 text-cx-text-2">{k.label}</td>
                    <td className="px-3"><input type="checkbox" name={`${k.kind}__in_app`} defaultChecked={k.in_app} aria-label={`${k.label}: in the bell`} /></td>
                    <td className="px-3"><input type="checkbox" name={`${k.kind}__email`} defaultChecked={k.email} aria-label={`${k.label}: email`} /></td>
                    <td className="px-3"><input type="checkbox" name={`${k.kind}__whatsapp`} defaultChecked={k.whatsapp} aria-label={`${k.label}: WhatsApp`} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-4"><Submit className={btnPrimary}>Save</Submit></div>
        </ActionForm>
      </Section>
    </div>
  );
}
