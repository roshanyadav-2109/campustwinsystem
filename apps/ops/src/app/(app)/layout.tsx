import { getOpsCtx } from "@/lib/context";
import { Shell } from "@/components/shell";

export const dynamic = "force-dynamic";

// Every signed-in page (the area folders of packages B-E live beside home/ under this group and get the shell).
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const ctx = await getOpsCtx();
  return <Shell ctx={ctx}>{children}</Shell>;
}
