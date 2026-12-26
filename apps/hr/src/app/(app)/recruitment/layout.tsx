import { getCtx } from "@/lib/context";
import { UpgradeNote } from "@/components/upgrade-note";
import { moduleOn } from "@/lib/modules";

export default async function RecruitmentLayout({ children }: { children: React.ReactNode }) {
  const ctx = await getCtx();
  if (!(await moduleOn(ctx, "recruitment"))) return <UpgradeNote ctx={ctx} feature="Hiring" />;
  return <>{children}</>;
}
