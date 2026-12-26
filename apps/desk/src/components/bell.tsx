import Link from "next/link";
import type { Ctx } from "@/lib/context";
import { loose } from "@/lib/loose";

// The bell in the top bar: how many notices are unread, and the way to them.
export async function Bell({ ctx }: { ctx: Ctx }) {
  const { count } = await loose(ctx.db).from("notification").select("id", { count: "exact", head: true }).eq("org_id", ctx.org.id).eq("user_id", ctx.userId).is("read_at", null);
  return <BellLink unread={count ?? 0} />;
}

export function BellLink({ unread = 0 }: { unread?: number }) {
  return (
    <Link href="/notifications" title="Notifications" aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}
      className="relative flex items-center rounded-[9px] p-2 text-cx-text-2 hover:bg-cx-hover hover:text-cx-text">
      <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M5 8.5a5 5 0 0 1 10 0c0 3.6 1.5 4.75 1.5 5.5h-13c0-.75 1.5-1.9 1.5-5.5Z" /><path d="M8.25 16.5a1.9 1.9 0 0 0 3.5 0" />
      </svg>
      {unread > 0 && <span aria-hidden className="absolute right-0 top-0 min-w-[16px] rounded-full bg-cx-bad px-1 text-center text-[10.5px] font-semibold leading-4 text-white">{unread > 99 ? "99+" : unread}</span>}
    </Link>
  );
}
