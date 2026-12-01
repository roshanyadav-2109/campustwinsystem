import { requireOffice } from "@/lib/context";
import { PageHeader } from "@/components/ui";
import { Tabs } from "@/components/tabs";

// Package D: the placement policy area. Every office role may read the active policy; the TPO head edits; coordinators decide opt-outs.
export default async function PolicyLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireOffice();
  const tabs = [{ href: "/office/policy", label: "Policy", exact: true }];
  if (ctx.isStaff) {
    tabs.push({ href: "/office/policy/simulate", label: "Test and simulate", exact: false });
    tabs.push({ href: "/office/policy/exceptions", label: "Exceptions", exact: false });
    tabs.push({ href: "/office/policy/opt-outs", label: "Opt-out requests", exact: false });
  }
  return (
    <div className="max-w-[1100px]">
      <PageHeader title="Placement policy" sub="Your institution's rules for offers, tiers, upgrades, PPOs and opting out. Checked when a student applies and when an offer is accepted." />
      <Tabs items={tabs} />
      {children}
    </div>
  );
}
