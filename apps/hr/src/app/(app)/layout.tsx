import { ClosedLinks } from "@/components/closed-links";
import { redirect } from "next/navigation";
import { getItCtx } from "@/lib/context";
import { Shell } from "@/components/shell";
import { OfficialEmailBanner } from "@/components/official-domains";
import { sweepSoon } from "@/lib/r2-queue";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const ctx = await getItCtx();
  // A new organisation sets itself up first (the owner or HR Head; others just work).
  if (!ctx.onboardingDone && (ctx.isOwner || ctx.isHrHead)) redirect("/setup");
  // Files whose delete failed, and uploads nobody finished, are cleared when an HR Head opens a page (at most every few minutes).
  if (ctx.isHrHead) await sweepSoon(ctx.db, ctx.org.id);
  return <Shell ctx={ctx}><ClosedLinks closed={ctx.closed} /><OfficialEmailBanner db={ctx.db} orgId={ctx.org.id} />{children}</Shell>;
}
