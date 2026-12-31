import { ClosedLinks } from "@/components/closed-links";
import { getOpsCtx } from "@/lib/context";
import { Shell } from "@/components/shell";
import { OfficialEmailBanner } from "@/components/official-domains";
import { sweepSoon } from "@/lib/r2-queue";
import { DeviceBar } from "@/components/device-bar";
import { ModeRequired } from "@/components/mode-required";

export const dynamic = "force-dynamic";

// Every signed-in page (the area folders of packages B-E live beside home/ under this group and get the shell).

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const ctx = await getOpsCtx();
  // failed file deletes and unfinished uploads are cleared when an admin or area head opens a page (at most every few minutes)
  if (!ctx.readOnly && (ctx.admin || ctx.writeAreas.length > 0)) await sweepSoon(ctx.db, ctx.school.id);
  return <Shell ctx={ctx}><ClosedLinks closed={ctx.closed} />{ctx.device && <DeviceBar name={ctx.device.name} person={ctx.device.staffName} idle={ctx.device.idle} />}<ModeRequired /><OfficialEmailBanner db={ctx.db} orgId={ctx.orgId} />{children}</Shell>;
}
