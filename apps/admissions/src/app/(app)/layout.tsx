import { getCtx } from "@/lib/context";
import { Shell } from "@/components/shell";
import { OfficialEmailBanner } from "@/components/official-domains";
import { ModeRequired } from "@/components/mode-required";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const ctx = await getCtx();
  return <Shell ctx={ctx}><ModeRequired /><OfficialEmailBanner db={ctx.db} orgId={ctx.org.id} />{children}</Shell>;
}
