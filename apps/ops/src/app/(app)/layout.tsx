import { getOpsCtx } from "@/lib/context";
import { Shell } from "@/components/shell";
import { sweepSoon } from "@/lib/r2-queue";
import { ModeRequired } from "@/components/mode-required";

export const dynamic = "force-dynamic";

// Every signed-in page (the area folders of packages B-E live beside home/ under this group and get the shell).

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const ctx = await getOpsCtx();
  // failed file deletes and unfinished uploads are cleared when an admin or area head opens a page (at most every few minutes)
  if (!ctx.readOnly && (ctx.admin || ctx.writeAreas.length > 0)) await sweepSoon(ctx.db, ctx.school.id);
  return <Shell ctx={ctx}><ModeRequired />{children}</Shell>;
}
