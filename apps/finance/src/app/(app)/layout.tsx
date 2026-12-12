import { getItCtx } from "@/lib/context";
import { Shell } from "@/components/shell";
import { OfficialEmailBanner } from "@/components/official-domains";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const ctx = await getItCtx();
  return <Shell ctx={ctx}><OfficialEmailBanner db={ctx.db} orgId={ctx.org.id} />{children}</Shell>;
}
