import { redirect } from "next/navigation";
import { can, getConsoleUser } from "@/lib/support";
import { Shell, PanelTitle } from "@/components/console/shell";
import { PanelLink } from "@/components/console/nav-link";
import { Crumbs } from "@/components/console/crumbs";

// Onboarding tracker (migration 1020): every new institution's set-up checklist and onboarding tasks, with owner, dates and
// blockers. Owner, Admin and Onboarding change it; Customer success sees their institutions and raises blockers.
export default async function OnboardingLayout({ children }: { children: React.ReactNode }) {
  const u = await getConsoleUser();
  if (!u || !can(u, "onboard.view")) redirect("/console?denied=1");
  return (
    <Shell
      panel={
        <>
          <PanelTitle title="Onboarding" sub="New institutions" />
          <div className="space-y-0.5">
            <PanelLink href="/console/onboarding" exact icon="new" label="In onboarding" />
            <PanelLink href="/console/onboarding/done" icon="check" label="Done" />
          </div>
        </>
      }
      crumbs={<Crumbs trail={[{ label: "Console", href: "/console" }, { label: "Onboarding", href: "/console/onboarding" }]} base="/console/onboarding" zones={{ done: "Done" }} />}
    >
      {children}
    </Shell>
  );
}
