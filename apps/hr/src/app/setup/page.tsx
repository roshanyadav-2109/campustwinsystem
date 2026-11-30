import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { Section, PageHeader, btnPrimary, btnGhost } from "@/components/ui";
import { ActionForm, Submit, Toaster } from "@/components/action-form";
import { BrandForm, CalendarForm, LocationsBox, NamesForm, loadSettings } from "@/components/setup-forms";
import { finishSetup } from "@/app/(app)/settings/actions";

export const metadata = { title: "Set up" };
export const dynamic = "force-dynamic";

// First-run set-up for a new organisation: branding, locations, year and week-offs,
// departments and designations, then the first employees. Everything can be changed
// later in Settings; "Skip" just opens the product.
export default async function Setup() {
  const ctx = await getCtx();
  const canEdit = ctx.isOwner || ctx.isHrHead;
  const [s, depts, desigs, staff, types] = await Promise.all([
    loadSettings(ctx),
    loose(ctx.db).from("department").select("id", { count: "exact", head: true }).eq("org_id", ctx.org.id),
    loose(ctx.db).from("designation").select("id", { count: "exact", head: true }).eq("org_id", ctx.org.id),
    loose(ctx.db).from("employee").select("id", { count: "exact", head: true }).eq("org_id", ctx.org.id),
    loose(ctx.db).from("leave_type").select("code, name, annual_quota").eq("org_id", ctx.org.id).order("code"),
  ]);
  const kind = ctx.org.name;

  return (
    <div className="min-h-dvh">
      <header className="flex h-12 items-center gap-3 border-b-[3px] bg-cx-bar px-4 text-white" style={{ borderBottomColor: ctx.brand.colour }}>
        <span className="text-[15px] font-semibold">Eternity</span>
        <span className="text-[15px] text-white/70">HR</span>
        <span className="ml-auto truncate text-[13px] text-white/80">{ctx.email}</span>
      </header>
      <main className="mx-auto w-full max-w-[860px] px-4 pb-16 pt-6 sm:px-6">
        <PageHeader
          title={`Set up ${kind}`}
          sub={ctx.billing.trialDaysLeft !== null ? `Your free trial has started: ${ctx.billing.trialDaysLeft} days. You can change everything here later in Settings.` : "You can change everything here later in Settings."}
        >
          <ActionForm action={finishSetup}><Submit className={btnPrimary} pending="Opening">Open Eternity HR</Submit></ActionForm>
        </PageHeader>

        {!canEdit && <p className="mb-4 text-[13.5px] text-cx-text-2">The account owner or an HR Head finishes this set-up.</p>}

        <div className="space-y-4">
          <Step n={1} title="Your name, logo and colour"><BrandForm s={s} canEdit={canEdit} /></Step>
          <Step n={2} title="Locations"><LocationsBox ctx={ctx} defaultState={s.default_state} /></Step>
          <Step n={3} title="Departments and designations">
            <div className="grid items-start gap-4 sm:grid-cols-2">
              <NamesForm table="department" title="Departments" placeholder={"One per line, for example\nAdministration\nAccounts\nScience"} count={depts.count ?? 0} />
              <NamesForm table="designation" title="Designations" placeholder={"One per line, for example\nPrincipal\nTeacher\nClerk"} count={desigs.count ?? 0} />
            </div>
          </Step>
          <Step n={4} title="Leave year and weekly off"><CalendarForm s={s} canEdit={canEdit} /></Step>
          <Step n={5} title="Leave types">
            <Section desc="Common Indian leave types are already set up. Change quotas and add more under Leave policy.">
              <ul className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
                {((types.data ?? []) as { code: string; name: string; annual_quota: number }[]).map((t) => (
                  <li key={t.code} className="flex justify-between text-[14px] text-cx-text-2"><span>{t.name}</span><span className="tabular-nums text-cx-muted">{Number(t.annual_quota)} days a year</span></li>
                ))}
              </ul>
            </Section>
          </Step>
          <Step n={6} title="Your first employees">
            <Section desc={(staff.count ?? 0) ? `${staff.count} employee(s) added so far.` : "Add people one by one, or bring them all in from an Excel file."}>
              <div className="flex flex-wrap gap-2">
                <ActionForm action={finishSetup}><input type="hidden" name="go" value="/employees/new" /><Submit className={btnGhost} pending="Opening">Finish set-up and add an employee</Submit></ActionForm>
                <ActionForm action={finishSetup}><input type="hidden" name="go" value="/employees" /><Submit className={btnGhost} pending="Opening">Finish set-up and import from Excel</Submit></ActionForm>
              </div>
              <p className="mt-2 text-[12.5px] text-cx-faint">Both finish this set-up and open the page.</p>
            </Section>
          </Step>
        </div>
      </main>
      <Toaster />
    </div>
  );
}

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <div>
      <h2 className="mb-2 text-[13px] font-semibold text-cx-text-2">Step {n}. {title}</h2>
      {children}
    </div>
  );
}
