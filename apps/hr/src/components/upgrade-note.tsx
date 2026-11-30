import Link from "next/link";
import type { Ctx } from "@/lib/context";
import { PageHeader, Section, btnPrimary } from "@/components/ui";

// Shown in place of a part of the product that is not on this organisation's plan.
export function UpgradeNote({ ctx, feature }: { ctx: Ctx; feature: string }) {
  const canChange = ctx.isOwner;
  return (
    <div className="max-w-[640px]">
      <PageHeader title={feature} />
      <Section>
        <p className="text-[14px] text-cx-text">{feature} is part of the HR + Payroll + Hiring and appraisal plan. Your organisation is on {ctx.billing.planName ?? "another plan"}.</p>
        <p className="mt-1 text-[13.5px] text-cx-muted">Nothing already saved is lost. Everything you have entered stays readable, and new work here starts as soon as the plan is changed.</p>
        {canChange
          ? <Link href="/settings/billing" className={`${btnPrimary} mt-4 inline-flex`}>See plans</Link>
          : <p className="mt-3 text-[13.5px] text-cx-muted">Ask the account owner to change the plan.</p>}
      </Section>
    </div>
  );
}
