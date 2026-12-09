import { redirect, notFound } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { getOwnerEmail } from "@/lib/owner";
import { ZoneHeader } from "@/components/console/table";
import { Section, inputCls, labelCls, btnDanger } from "@/components/console/ui";
import { ActForm } from "@/components/console/link-forms";
import { closeInstitution } from "@/app/console/closure-actions";

export const metadata = { title: "Close an institution" };

// /console/closures/new?school=<id> closes one campus (or a standalone school); ?account=<id> closes a whole account.
export default async function CloseNewPage({ searchParams }: { searchParams: Promise<{ school?: string; account?: string }> }) {
  if (!(await getOwnerEmail())) redirect("/console");
  const sp = await searchParams;
  const admin = createAdminClient();
  const core = admin.schema("core" as never);
  const kind = sp.account ? "account" : "campus";
  let name = "";
  if (kind === "campus") {
    const { data } = await admin.from("school").select("name").eq("id", Number(sp.school)).maybeSingle();
    name = data?.name ?? "";
  } else {
    const { data } = await core.from("institution_account" as never).select("name").eq("id" as never, sp.account as never).maybeSingle();
    name = (data as { name?: string } | null)?.name ?? "";
  }
  if (!name) notFound();
  const { data: scope } = await core.rpc("closure_scope" as never, { p_kind: kind, p_school: kind === "campus" ? Number(sp.school) : null, p_account: kind === "account" ? sp.account : null } as never);
  const sc = (scope ?? {}) as { schools?: number[]; orgs?: string[]; universities?: number[] };
  const { data: setting } = await core.from("closure_setting" as never).select("grace_days").maybeSingle();
  const grace = (setting as { grace_days?: number } | null)?.grace_days ?? 30;

  return (
    <div>
      <ZoneHeader title={`Close ${name}`} sub={kind === "account" ? "The whole account: every campus and every product organisation" : "This campus only"} />
      <div className="max-w-2xl space-y-4">
        <Section title="What happens">
          <ul className="list-disc space-y-1 pl-5 text-[13.5px] text-cx-text-2">
            <li>At once: nobody can sign in to it (their other institutions are not affected), its sign-in page says the account is closed, and its data becomes read-only.</li>
            <li>Queued notifications, emails and webhooks for it are cancelled; scheduled jobs skip it.</li>
            <li>It covers {sc.schools?.length ?? 0} campus{(sc.schools?.length ?? 0) === 1 ? "" : "es"}{sc.orgs?.length ? ` and ${sc.orgs.length} product organisation${sc.orgs.length === 1 ? "" : "s"}` : ""}{kind === "campus" && !sc.orgs?.length ? " (its group's HR and Finance stay open)" : ""}.</li>
            <li>For {grace} days you or the account&apos;s main admin can restore it with one click, and download a full export.</li>
            <li>Then the nightly job moves its rows to the archive database (unless on legal hold). Nothing is deleted without a checked copy.</li>
          </ul>
        </Section>
        <Section title="Confirm">
          <ActForm action={closeInstitution} submit="Close it" btn={btnDanger} className="space-y-3">
            <input type="hidden" name="kind" value={kind} />
            <input type="hidden" name="school" value={sp.school ?? ""} />
            <input type="hidden" name="account" value={sp.account ?? ""} />
            <input type="hidden" name="name" value={name} />
            <div><label className={labelCls} htmlFor="c-reason">Reason <span className="text-cx-bad">*</span></label>
              <input id="c-reason" name="reason" required minLength={3} className={inputCls} placeholder="For example: contract ended on 31 March" /></div>
            <div><label className={labelCls} htmlFor="c-confirm">Type <span className="font-semibold text-cx-text">{name}</span> to confirm <span className="text-cx-bad">*</span></label>
              <input id="c-confirm" name="confirm" required autoComplete="off" className={inputCls} /></div>
          </ActForm>
        </Section>
      </div>
    </div>
  );
}
