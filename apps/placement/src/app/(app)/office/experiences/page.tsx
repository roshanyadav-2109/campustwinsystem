import { requireOffice } from "@/lib/context";
import { loose } from "@/lib/loose";
import { PageHeader, Section, Empty, inputBase, btnPrimary, btnGhost } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { ExperienceCard } from "@/components/experience-card";
import type { Experience } from "@/lib/experience";
import { decideExperience } from "./actions";

export const metadata = { title: "Interview experiences" };
export const dynamic = "force-dynamic";

const VIEWS: [string, string][] = [["pending", "Waiting to be checked"], ["approved", "Published"], ["rejected", "Sent back"]];

export default async function OfficeExperiences({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const c = await requireOffice();
  const sp = await searchParams;
  const show = VIEWS.some((v) => v[0] === sp.show) ? sp.show! : "pending";
  const { data } = await loose(c.db).rpc("experiences", { p_org: c.org.id, p_status: show });
  const list = (data ?? []) as Experience[];
  return (
    <div className="max-w-[960px] space-y-4">
      <PageHeader title="Interview experiences">
        <form className="flex items-center gap-2">
          <label htmlFor="show" className="sr-only">Show</label>
          <select id="show" name="show" defaultValue={show} className={inputBase}>{VIEWS.map(([v, label]) => <option key={v} value={v}>{label}</option>)}</select>
          <button className={btnGhost}>Show</button>
        </form>
      </PageHeader>
      {list.length ? list.map((e) => (
        <ExperienceCard key={e.id} e={e}>
          {e.can_decide && (
            <div className="flex flex-wrap items-end gap-3">
              {e.status !== "approved" && (
                <ActionForm action={decideExperience}><input type="hidden" name="id" value={e.id} /><input type="hidden" name="decision" value="approve" /><Submit className={btnPrimary} pending="Publishing">Publish</Submit></ActionForm>
              )}
              {e.status !== "rejected" && (
                <ActionForm action={decideExperience} className="flex flex-wrap items-center gap-2">
                  <input type="hidden" name="id" value={e.id} /><input type="hidden" name="decision" value="reject" />
                  <label htmlFor={`why${e.id}`} className="sr-only">Reason</label>
                  <input id={`why${e.id}`} name="reason" required maxLength={500} placeholder="Reason *" className={`${inputBase} w-64`} />
                  <Submit className={btnGhost} pending="Sending">Send back</Submit>
                </ActionForm>
              )}
            </div>
          )}
        </ExperienceCard>
      )) : <Section><Empty>Nothing here.</Empty></Section>}
    </div>
  );
}
