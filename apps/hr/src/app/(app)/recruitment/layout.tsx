import { getCtx } from "@/lib/context";
import { Tabs } from "@/components/tabs";
import { UpgradeNote } from "@/components/upgrade-note";
import { moduleOn } from "@/lib/modules";

export default async function RecruitmentLayout({ children }: { children: React.ReactNode }) {
  const ctx = await getCtx();
  if (!(await moduleOn(ctx, "recruitment"))) return <UpgradeNote ctx={ctx} feature="Recruitment" />;
  const hr = ctx.roles.includes("hr_head") || ctx.roles.includes("hr_exec") || ctx.isAdmin;
  const items = hr
    ? [{ href: "/recruitment/pipeline", label: "Candidates" }, { href: "/recruitment/openings", label: "Openings" },
       { href: "/recruitment/requisitions", label: "Requisitions" }, { href: "/recruitment/settings", label: "Settings" }]
    : [{ href: "/recruitment/requisitions", label: "Requisitions" }];
  return (
    <div>
      <Tabs items={items} />
      {children}
    </div>
  );
}
