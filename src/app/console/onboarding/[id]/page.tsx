import Link from "@/components/ui/hover-link";
import { notFound } from "next/navigation";
import { can, requirePerm } from "@/lib/support";
import * as O from "@/lib/onboarding";
import { dmy } from "@/lib/sales-shared";
import { ZoneHeader } from "@/components/console/table";
import { LogoUpload } from "@/components/console/logo-upload";
import { DrawingUpload } from "@/components/console/drawing-upload";
import { createAdminClient } from "@/lib/supabase/admin";
import { Section, btnGhost } from "@/components/console/ui";
import { ChecklistView, type Checklist } from "@/components/console/golive-progress";
import { Progress } from "@/components/console/onboarding-list";
import { OnbSettings, TaskDone, TaskRemove, TaskForm, TaskEdit, BlockerForm, ResolveBlocker, SignoffForm } from "@/components/console/onboarding-forms";

export const metadata = { title: "Onboarding" };
const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" });

export default async function OnboardingDetail({ params }: { params: Promise<{ id: string }> }) {
  const u = await requirePerm("onboard.view");
  const id = Number((await params).id);
  if (!Number.isInteger(id)) notFound();
  const g = await O.get(u.email, id);
  const o = g.onboarding;
  if (!o) notFound();
  const tasks = g.tasks ?? [];
  const blockers = g.blockers ?? [];
  const manage = !!g.can_manage;
  const inst = o.institution;
  const camps = o.checklist_detail?.campuses ?? [];
  // the logo and the drawing of its sign-in page, set while onboarding (owner, 28 Dec 2026)
  const { data: look } = inst && can(u, "inst.manage")
    ? await createAdminClient().from(inst.kind === "university" ? "university" : "school").select("logo_url, primary_color, login_art_url" as never).eq("id", inst.id).maybeSingle() : { data: null };
  const page = look as { logo_url: string | null; primary_color: string | null; login_art_url: string | null } | null;
  return (
    <div className="space-y-4">
      <ZoneHeader title={o.name} sub={`${O.OSTATUS[o.status]} · ${o.live ? `live since ${dmy(o.went_live_on)}` : "not live yet"}${o.owner ? ` · owner ${o.owner.name}` : ""}`}>
        {inst && can(u, "inst.all", "inst.assigned") && <Link href={`/console/${inst.kind}/${inst.id}`} className={btnGhost}>Institution</Link>}
        {o.customer_id && can(u, "money.view", "golive") && <Link href={`/console/billing/customers/${o.customer_id}`} className={btnGhost}>Customer</Link>}
      </ZoneHeader>

      <div className="grid items-start gap-4 xl:grid-cols-3">
        <div className="space-y-4 xl:col-span-2">
          <Section title="Progress">
            <Progress pct={o.pct} label="Onboarding done" />
            <p className="mt-2 text-[13px] text-cx-muted">Set-up checklist {o.checklist_done} of {o.checklist} steps · onboarding tasks {o.tasks_done} of {o.tasks}
              {o.checklist_at ? ` · checklist read ${when(o.checklist_at)}` : ""}</p>
            {camps.length > 0
              ? <div className="mt-4"><ChecklistView lists={camps.map((c) => ({ id: c.id, name: c.name, g: c.steps as Checklist }))} /></div>
              : <p className="mt-3 text-[13px] text-cx-text-2">The set-up checklist starts when the institution goes live (Billing, Go live).</p>}
          </Section>

          <Section title="Tasks" flush>
            <ul className="divide-y divide-cx-line">
              {tasks.map((t) => (
                <li key={t.id} className="flex flex-wrap items-start gap-3 px-5 py-3">
                  <span aria-hidden className={`mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold ${t.done_at ? "bg-cx-text text-white" : "border border-cx-line-strong text-cx-muted"}`}>{t.done_at ? "✓" : ""}</span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[13.5px] text-cx-text">{t.title}<span className="sr-only">{t.done_at ? " (done)" : " (open)"}</span></p>
                    <p className="text-[12.5px] text-cx-muted">
                      {O.KIND[t.kind]}
                      {t.owner ? ` · ${t.owner.name}` : ""}
                      {t.scheduled_at ? ` · ${when(t.scheduled_at)}` : t.due_on ? ` · due ${dmy(t.due_on)}` : ""}
                      {t.audience ? ` · for ${t.audience}` : ""}
                      {t.done_at ? ` · done ${dmy(t.done_at)} by ${t.done_by}` : ""}
                      {t.overdue && <strong className="text-cx-bad"> · overdue</strong>}
                    </p>
                    {t.note && <p className="text-[12.5px] text-cx-text-2">{t.note}</p>}
                  </div>
                  {manage && <div className="flex flex-wrap items-center gap-2"><TaskDone id={t.id} done={!!t.done_at} /><TaskEdit id={o.id} people={g.people ?? []} task={t} /><TaskRemove id={t.id} /></div>}
                </li>
              ))}
              {tasks.length === 0 && <li className="px-5 py-6 text-[13px] text-cx-muted">No tasks.</li>}
            </ul>
            {manage && <div className="border-t border-cx-line p-5"><p className="mb-3 text-[14px] font-semibold text-cx-text">Add a task</p><TaskForm id={o.id} people={g.people ?? []} /></div>}
          </Section>
        </div>

        <div className="space-y-4">
          {inst && page && (
            <Section title="Sign-in page">
              <div className="space-y-4">
                <LogoUpload kind={inst.kind === "university" ? "university" : "school"} id={inst.id} name={o.name} url={page.logo_url} />
                <DrawingUpload kind={inst.kind === "university" ? "university" : "school"} id={inst.id} name={o.name} url={page.login_art_url} color={page.primary_color} />
              </div>
            </Section>
          )}
          {manage && (
            <Section title="Owner and dates">
              <OnbSettings id={o.id} owners={g.owners ?? []} owner={o.owner?.id ?? null} target={o.target_golive} status={o.status} />
            </Section>
          )}
          <Section title="Blockers">
            <ul className="space-y-3">
              {blockers.map((b) => (
                <li key={b.id} className="text-[13.5px]">
                  <p className={b.resolved_at ? "text-cx-muted line-through" : "text-cx-text"}>{b.body}</p>
                  <p className="text-[12.5px] text-cx-muted">{b.task ? `${b.task} · ` : ""}{b.raised_by}, {dmy(b.raised_at)}
                    {b.resolved_at ? ` · resolved ${dmy(b.resolved_at)}${b.resolution ? `: ${b.resolution}` : ""}` : ""}</p>
                  {!b.resolved_at && <div className="mt-1"><ResolveBlocker id={b.id} /></div>}
                </li>
              ))}
              {blockers.length === 0 && <li className="text-[13px] text-cx-muted">Nothing blocking.</li>}
            </ul>
            <div className="mt-4 border-t border-cx-line pt-4"><BlockerForm id={o.id} tasks={tasks.filter((t) => !t.done_at).map((t) => ({ id: t.id, title: t.title }))} /></div>
          </Section>
          <Section title="Customer sign-off">
            {o.signed_off_on
              ? <p className="text-[13.5px] text-cx-text">Signed off by {o.signed_off_name} on {dmy(o.signed_off_on)}<span className="block text-[12.5px] text-cx-muted">Recorded by {o.signed_off_by}</span></p>
              : manage && o.live ? <SignoffForm id={o.id} /> : <p className="text-[13px] text-cx-muted">{o.live ? "Not signed off yet." : "After go-live."}</p>}
          </Section>
        </div>
      </div>
    </div>
  );
}
