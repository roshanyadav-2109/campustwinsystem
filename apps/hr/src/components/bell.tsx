import Link from "next/link";
import type { Ctx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { Icon } from "@/components/icons";

type Item = { id: number; kind: string; title: string; body: string | null; at: string; read: boolean };

const when = (ts: string) => new Date(ts).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" });

// The bell in the top bar: one small database call for the unread count and the latest eight notices.
// Opening a notice marks it read and goes to the page it is about.
export async function Bell({ ctx }: { ctx: Ctx }) {
  const { data } = await loose(ctx.db).rpc("my_bell", { p_org: ctx.org.id });
  const chat = Number(data?.chat ?? 0);
  const unread = Number(data?.unread ?? 0) + chat;
  const items = (data?.items ?? []) as Item[];
  return (
    <details className="relative">
      <summary className="relative flex cursor-pointer list-none items-center rounded-md p-2 text-white hover:bg-white/15" aria-label={unread ? `Notifications, ${unread >= 100 ? "99+" : unread} unread` : "Notifications"}>
        <Icon name="bell" size={19} />
        {unread > 0 && (
          <span aria-hidden className="absolute -right-0.5 -top-0.5 min-w-[16px] rounded-full bg-[#e5304b] px-1 text-center text-[10.5px] font-semibold leading-4 text-white">{unread >= 100 ? "99+" : unread}</span>
        )}
      </summary>
      <div className="absolute right-0 z-40 mt-2 w-[320px] max-sm:fixed max-sm:inset-x-3 max-sm:top-14 max-sm:w-auto max-w-[calc(100vw-1.5rem)] overflow-hidden edge rounded-xl bg-cx-card py-1 text-cx-text shadow-[0_8px_24px_rgba(0,0,0,0.12)]">
        {items.length ? (
          <ul className="max-h-[360px] divide-y divide-cx-line overflow-y-auto">
            {items.map((n) => (
              <li key={n.id}>
                {/* a plain link: opening a notice marks it read, so it must never be prefetched */}
                <a href={`/notifications/go/${n.id}`} className="flex items-start gap-2 px-3 py-2 hover:bg-cx-raised">
                  <span aria-hidden className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${n.read ? "bg-transparent" : "bg-cx-text"}`} />
                  <span className="min-w-0 flex-1">
                    <span className={`block truncate text-[13px] ${n.read ? "text-cx-text-2" : "font-medium text-cx-text"}`}>{n.title}</span>
                    {n.body && <span className="block truncate text-[12px] text-cx-muted">{n.body}</span>}
                    <span className="block text-[11.5px] text-cx-faint">{when(n.at)}</span>
                  </span>
                </a>
              </li>
            ))}
          </ul>
        ) : <p className="px-3 py-4 text-[13px] text-cx-muted">Nothing new.</p>}
        {chat > 0 && <Link href="/chat" className="block border-t border-cx-line px-3 py-2 text-[13px] font-medium text-cx-text hover:bg-cx-raised">{chat >= 100 ? "99+" : chat} unread chat message{chat === 1 ? "" : "s"}</Link>}
        <Link href="/notifications" className="block border-t border-cx-line px-3 py-2 text-[13px] font-medium text-cx-link hover:bg-cx-raised">See all and choose what you hear about</Link>
      </div>
    </details>
  );
}
