import Link from "next/link";
import { loose } from "@/lib/loose";
import { Status, linkCls } from "@/components/ui";
import type { Ctx } from "@/lib/context";

// 1077: gateway payments waiting for a person (only the owner and Finance Heads get a count).
export async function ReviewNotice({ db, org }: { db: Ctx["db"]; org: string }) {
  const { data } = await loose(db).rpc("gateway_review_count", { p_org: org });
  const n = Number(data ?? 0);
  if (!n) return null;
  return (
    <p role="status" className="mb-3 flex flex-wrap items-center gap-3 rounded-md border border-cx-line bg-cx-card px-4 py-2.5 text-[13.5px] text-cx-text">
      <Status tone="warn">{n} online payment{n === 1 ? " needs" : "s need"} your review</Status>
      <Link href="/fees/gateways/review" className={linkCls}>To review</Link>
    </p>
  );
}
