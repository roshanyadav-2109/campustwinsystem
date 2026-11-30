import { getCtx } from "@/lib/context";
import { moduleOn } from "@/lib/modules";
import { UpgradeNote } from "@/components/upgrade-note";

export default async function AppraisalLayout({ children }: { children: React.ReactNode }) {
  const ctx = await getCtx();
  if (!(await moduleOn(ctx, "appraisal"))) return <UpgradeNote ctx={ctx} feature="Appraisal" />;
  return <>{children}</>;
}
