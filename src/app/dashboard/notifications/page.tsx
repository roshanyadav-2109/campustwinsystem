import Link from "@/components/ui/hover-link";
import { guardTab } from "@/lib/access";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty";
import { createClient } from "@/lib/supabase/server";
import { MarkAllRead } from "@/components/notifications/mark-all-read";
import { NotificationPrefs } from "@/components/notifications/prefs";
import { PrefsPanel } from "@/components/notifications/prefs-panel";
import { Facts, PanelButton, Records } from "@/components/student/record-list";
import { Btn, PageHead } from "@/ui/parts";
import type { Pref } from "@/app/dashboard/notifications/prefs-actions";
import { getSession } from "@/lib/session";
import { notificationHref } from "@/lib/ops-link";
import { higherWords } from "@/i18n/translate";

type Row = { id: number; title: string; body: string; link: string | null; created_at: string; read_at: string | null };

// The person's own notifications at this institution, newest first.
export default async function NotificationsPage() {
  const denied = await guardTab("/dashboard/notifications");
  if (denied) return denied;
  const supabase = await createClient();
  const [{ data }, { data: prefData }, session] = await Promise.all([
    supabase.rpc("my_notifications" as never, { p_limit: 100 } as never),
    supabase.rpc("my_notification_prefs" as never),
    getSession(),
  ]);
  const slug = session?.school.slug ?? null;
  const prefs = ((prefData ?? []) as unknown as Pref[]).map((p) => ({ ...p, label: higherWords(p.label, session?.school.edition) }));
  const rows = (data ?? []) as unknown as Row[];
  const unread = rows.filter((r) => !r.read_at).map((r) => r.id);

  if (session?.role === "student" || session?.role === "guardian") {
    const at = (d: string, o: Intl.DateTimeFormatOptions) => new Date(d).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", ...o });
    return (
      <div>
        <PageHead title="Notifications">
          {prefs.length > 0 && <PanelButton kind="secondary" label="How I am told"><PrefsPanel prefs={prefs} /></PanelButton>}
        </PageHead>
        <Records art="no-notifications" label="Notifications" none="No notifications yet." right={unread.length > 0 ? <MarkAllRead ids={unread} /> : undefined}
          columns={[{ label: "Date", width: "13%" }, { label: "About", width: "28%" }, { label: "Message", wide: true }, { label: "Status", width: "10%" }]}
          filters={unread.length > 0 ? [{ key: "show", label: "Show", options: [{ value: "", label: "All" }, { value: "new", label: "New" }] }] : []}
          rows={rows.map((r) => {
            // Operations notices ("/ops/...", "/hostel/...") open on ops.campustwin.org; CampusTwin's own stay in-app
            const to = notificationHref(r.link, slug);
            const day = at(r.created_at, { day: "numeric", month: "short", year: "numeric" });
            return {
              id: r.id, name: r.title, group: day, tags: { show: r.read_at ? "" : "new" },
              cells: [day, <span key="t" className={r.read_at ? undefined : "font-semibold"}>{r.title}</span>, <span key="b" className="line-clamp-1">{r.body}</span>, r.read_at ? "Read" : <b key="n" className="font-semibold">New</b>],
              body: (
                <>
                  <p className="whitespace-pre-line text-[14px] leading-[22px] text-ink-900">{r.body}</p>
                  <Facts facts={[["Sent", `${day}, ${at(r.created_at, { hour: "numeric", minute: "2-digit" })}`]]} />
                </>
              ),
              foot: to && (to.external ? <a href={to.href} className="kc-btn kc-btn-primary kc-btn-md">Open</a> : <Btn kind="primary" href={to.href}>Open</Btn>),
            };
          })} />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <PageHeader title="Notifications" />
      <NotificationPrefs prefs={prefs} />
      {rows.length === 0 ? (
        <EmptyState art="no-notifications" title="No notifications yet" />
      ) : (
        <>
          {unread.length > 0 && <MarkAllRead ids={unread} />}
          <Card>
            <CardBody className="p-0">
              <ul>
                {rows.map((r) => (
                  <li key={r.id} className="border-b border-hair px-4 py-3 last:border-b-0">
                    <div className="flex items-start gap-3">
                      <span aria-hidden className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${r.read_at ? "bg-transparent" : "bg-[#c8102e]"}`} />
                      <div className="min-w-0 flex-1">
                        <p className={`text-[14px] ${r.read_at ? "text-ink-700" : "font-semibold text-ink-900"}`}>{r.title}</p>
                        <p className="mt-0.5 whitespace-pre-line text-[13px] text-ink-700">{r.body}</p>
                        <p className="mt-1 text-[12px] text-ink-500">
                          {new Date(r.created_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
                          {(() => {
                            // Operations notices ("/ops/...", "/hostel/...") open on ops.campustwin.org; CampusTwin's own stay in-app
                            const to = notificationHref(r.link, slug);
                            if (!to) return null;
                            return <> {to.external
                              ? <a className="text-[#2a5ee0] hover:underline" href={to.href}>Open</a>
                              : <Link className="text-[#2a5ee0] hover:underline" href={to.href}>Open</Link>}</>;
                          })()}
                        </p>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            </CardBody>
          </Card>
        </>
      )}
    </div>
  );
}
