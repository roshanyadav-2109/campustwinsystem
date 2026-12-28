import type { OpsCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { Icon } from "@/components/icons";

type Item = { id: number; title: string; body: string | null; link: string | null; created_at: string; read_at: string | null };

const BASE = process.env.NEXT_PUBLIC_BASE_DOMAIN || "campustwin.org";
const when = (ts: string) => new Date(ts).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" });

const OPS_PATH = /^\/(hostel|mess|transport|library|gate|front-desk|inventory|facilities|maintenance|assets|units)(\/|\?|#|$)/;

// Where a notice opens: an Operations page ("https://ops..." or "/ops/..." is kept here), anything else on CampusTwin.
function target(link: string | null, slug: string): string | null {
  if (!link) return null;
  if (/^https:\/\/[a-z0-9.-]+\.campustwin\.org\//.test(link)) return link;
  if (link.startsWith("/ops/")) return link.slice(4);
  // bare Operations paths stored by the Ops functions (CampusTwin's inbox sends these to ops.campustwin.org too)
  if (OPS_PATH.test(link)) return link;
  if (link.startsWith("/") && !link.startsWith("//")) return `https://${slug}${process.env.NEXT_PUBLIC_HOST_SUFFIX || ""}.${BASE}${link}`;
  return null;
}

// The bell: the latest eight notices for this staff member (CampusTwin's notification table; row security decides).
export async function Bell({ ctx }: { ctx: OpsCtx }) {
  const { data } = await loose(ctx.db.schema("comms" as never) as never).from("notification").select("id, title, body, link, created_at, read_at")
    .eq("staff_id", ctx.staff.id).order("created_at", { ascending: false }).limit(8);
  const items = (data ?? []) as Item[];
  const unread = items.filter((n) => !n.read_at).length;
  return (
    <details className="relative">
      <summary className="relative flex cursor-pointer list-none items-center rounded-[9px] p-2 text-cx-text-2 hover:bg-cx-hover hover:text-cx-text [&::-webkit-details-marker]:hidden" aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}>
        <Icon name="announcements" size={18} />
        {unread > 0 && <span aria-hidden className="absolute -right-0.5 -top-0.5 min-w-[16px] rounded-full bg-cx-bad px-1 text-center text-[10.5px] font-semibold leading-4 text-white">{unread}</span>}
      </summary>
      <div className="absolute right-0 z-40 mt-1 w-[320px] max-w-[calc(100vw-1.5rem)] overflow-hidden rounded-[10px] border border-cx-line bg-white py-1 text-cx-text shadow-[0_12px_32px_rgba(0,0,0,0.12)]">
        {items.length ? (
          <ul className="max-h-[360px] overflow-y-auto">
            {items.map((n) => {
              const href = target(n.link, ctx.school.slug);
              const inner = (
                <>
                  <span aria-hidden className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${n.read_at ? "bg-transparent" : "bg-cx-accent"}`} />
                  <span className="min-w-0 flex-1">
                    <span className={`block truncate text-[13px] ${n.read_at ? "text-cx-text-2" : "font-medium text-cx-text"}`}>{n.title}</span>
                    {n.body && <span className="block truncate text-[12px] text-cx-muted">{n.body}</span>}
                    <span className="block text-[11.5px] text-cx-muted">{when(n.created_at)}</span>
                  </span>
                </>
              );
              return (
                <li key={n.id}>
                  {href ? <a href={href} className="flex items-start gap-2 px-3 py-2 hover:bg-cx-raised">{inner}</a> : <div className="flex items-start gap-2 px-3 py-2">{inner}</div>}
                </li>
              );
            })}
          </ul>
        ) : <p className="px-3 py-4 text-[13px] text-cx-muted">Nothing new.</p>}
      </div>
    </details>
  );
}
