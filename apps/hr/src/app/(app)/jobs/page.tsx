import { redirect } from "next/navigation";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { moduleOn } from "@/lib/modules";
import { employmentLabel, fmtDate } from "@/lib/format";
import { STAGE_LABEL } from "@/lib/recruit";
import { PageHeader, Section, Empty, Status, inputCls, labelCls, btnPrimary } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { UpgradeNote } from "@/components/upgrade-note";
import { applyInternal } from "./actions";

export const metadata = { title: "Internal jobs" };

type Job = {
  id: number; title: string; department: string | null; location: string | null; type: string; closes_on: string | null;
  description: string | null; requirements: string | null; public: boolean; my_stage: string | null;
};

// Posts that are open now, including those not shown on the public careers page. An employee can apply
// without typing their details again, and sees where their own application stands.
export default async function Jobs() {
  const ctx = await getCtx();
  if (!ctx.employeeId) redirect("/home");
  if (!(await moduleOn(ctx, "recruitment"))) return <UpgradeNote ctx={ctx} feature="Internal jobs" />;
  const { data } = await loose(ctx.db).rpc("internal_openings", { p_org: ctx.org.id });
  const jobs = (data ?? []) as Job[];
  return (
    <div className="max-w-[860px]">
      <PageHeader title="Internal jobs" sub="Open posts you can apply for. HR sees your application with your employee details." />
      {jobs.length ? (
        <div className="space-y-4">
          {jobs.map((j) => (
            <Section key={j.id} title={j.title} desc={[j.department, j.location, employmentLabel(j.type), j.closes_on ? `apply by ${fmtDate(j.closes_on)}` : null, j.public ? null : "internal only"].filter(Boolean).join(" · ")}
              right={j.my_stage ? <Status tone={j.my_stage === "rejected" ? "off" : "ok"}>{STAGE_LABEL[j.my_stage] ?? j.my_stage}</Status> : undefined}>
              {j.description && <div className="whitespace-pre-line text-[14px] leading-6 text-cx-text-2">{j.description}</div>}
              {j.requirements && <div className="mt-3 whitespace-pre-line text-[13.5px] text-cx-text-2"><span className="font-medium text-cx-text">What we look for. </span>{j.requirements}</div>}
              {!j.my_stage && (
                <ActionForm action={applyInternal} reset className="mt-4 space-y-3 border-t border-cx-line pt-4">
                  <input type="hidden" name="opening" value={j.id} />
                  <div><label htmlFor={`jc-${j.id}`} className={labelCls}>A few words for HR (optional)</label>
                    <textarea id={`jc-${j.id}`} name="cover" rows={3} maxLength={2000} className={inputCls} /></div>
                  <Submit className={btnPrimary} pending="Sending">Apply</Submit>
                </ActionForm>
              )}
            </Section>
          ))}
        </div>
      ) : <Section><Empty>There are no open posts right now.</Empty></Section>}
    </div>
  );
}
