import { ClosedLinks } from "@/components/closed-links";
import { getCtx } from "@/lib/context";
import { Shell } from "@/components/shell";
import { OfficialEmailBanner } from "@/components/official-domains";
import { ModeRequired } from "@/components/mode-required";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const ctx = await getCtx();
  return <Shell ctx={ctx}><ClosedLinks closed={ctx.closed} /><ModeRequired /><OfficialEmailBanner db={ctx.db} orgId={ctx.org.id} />{children}</Shell>;
}
