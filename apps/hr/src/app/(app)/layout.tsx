import { redirect } from "next/navigation";
import { getCtx } from "@/lib/context";
import { Shell } from "@/components/shell";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const ctx = await getCtx();
  // A new organisation sets itself up first (the owner or HR Head; others just work).
  if (!ctx.onboardingDone && (ctx.isOwner || ctx.isHrHead)) redirect("/setup");
  return <Shell ctx={ctx}>{children}</Shell>;
}
