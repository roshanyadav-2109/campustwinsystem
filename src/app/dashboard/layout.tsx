import { ClosedLinks } from "@/components/closed-links";
import { twinOn } from "@/lib/voice";
import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { I18nProvider } from "@/i18n/provider";
import { getSession } from "@/lib/session";
import { slugFromHost } from "@/lib/brand-server";
import { APP_SLUG } from "@/lib/app-host";
import { getT } from "@/i18n/server";
import { higherWords } from "@/i18n/translate";
import { AppShell } from "@/components/app-shell";
import { talkRedirect } from "@/lib/talk-host";
import type { NavRole } from "@/lib/nav";
import { goOps, opsAway, opsOnly } from "@/lib/ops-link";
import { FileFamilyProvider } from "@/ui/file-icon";
import { fileFamily } from "@/ui/file-family";
import { IS_SANDBOX_BUILD, sandboxReady } from "@/lib/sandbox";
import { callOn } from "@/lib/voice";
import { onPhone } from "@/phone/on-phone";
import { getMyChildren } from "@/lib/data/analytics";
import { chosenChildCookie } from "@/lib/chosen-child-server";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  // a password sign-in that has not passed its second step goes there first (also enforced in the proxy and the database)
  const { owesSecondStep } = await import("@/lib/supabase/server");
  if (await owesSecondStep()) redirect("/verify-2step");
  // asked to set a PIN from the sign-in page ("First time here?" / "Forgot your PIN?"): no way in until it is saved
  if ((await (await import("next/headers")).cookies()).get((await import("@/lib/auth/pin")).PIN_DUE_COOKIE)) redirect("/pin/set");
  // the phone app's address is no institution: find the person's own and open it
  if (slugFromHost((await headers()).get("host")) === APP_SLUG) redirect("/open");
  const session = await getSession();
  // Signed in but with no school record behind the login (or a Google email
  // the office has since changed): sign them out properly, with a reason.
  if (!session) {
    // CampusTwin Support with no "can make changes" grant here (or one that has ended): say so, don't sign them out
    // of the company console (0273).
    const { SupportNoAccess, isSupportLogin } = await import("@/components/access/support-no-access");
    if (await isSupportLogin()) return <SupportNoAccess />;
    redirect("/auth/signout?error=google_not_registered");
  }
  // Sessions are shared across *.campustwin.org, so the address and the account
  // must agree: someone opening an institution they do not belong to is told so
  // (with links to their own) instead of seeing their data under its name. A
  // central university admin may move between that university's own campuses.
  const host = (await headers()).get("host");
  const hostSlug = slugFromHost(host);
  if (hostSlug && hostSlug !== "console" && session.school.slug && hostSlug !== session.school.slug) {
    // The session already follows the person's membership on this website
    // (see getSession); still a mismatch means they do not belong here.
    const ownCampus = session.campuses.some((c) => c.slug === hostSlug);
    if (!ownCampus) {
      const { NotAMember } = await import("@/components/access/not-a-member");
      return <NotAMember hostSlug={hostSlug} />;
    }
  }
  // A suspended institution can't use the app (company console sets this).
  if (session.school.status === "suspended") {
    const { Suspended } = await import("@/components/suspended");
    return <Suspended name={session.school.name} />;
  }
  // A closed institution (0930): only its account's main admin gets this far; they can restore it or download its records.
  if (session.school.status === "closed" || session.school.status === "archived") {
    const { Closed } = await import("@/components/closed");
    const { getMine } = await import("@/app/dashboard/settings/close-institution/actions");
    const mine = await getMine();
    if (!mine.length) return <Closed name={session.school.name} archived={session.school.status === "archived"} />;
    const { exportsOf } = await import("@/app/dashboard/settings/close-institution/load");
    const { ClosePanel } = await import("@/app/dashboard/settings/close-institution/close-panel");
    return <Closed name={session.school.name} archived={session.school.status === "archived"}><ClosePanel mine={mine} exports={await exportsOf(mine)} /></Closed>;
  }
  const { t, locale } = await getT(session.school.edition);
  const { createClient } = await import("@/lib/supabase/server");
  const supabase = await createClient();
  const { menuTrim } = await import("@/lib/menu-trim");
  const [{ data: inst }, { data: unread }, trim, { data: officeMail }, , { data: readOnly }, family] = await Promise.all([
    supabase.rpc("my_institutions" as never),
    supabase.rpc("my_unread_notifications" as never),
    menuTrim(session, supabase as never),
    // office work on a personal email (0988): a warning to that login; existing roles are not removed
    session.role === "staff" ? supabase.rpc("office_email_check_me" as never) : Promise.resolve({ data: null }),
    // CampusTwin Support on the institution's website: in its access log (once per 10 minutes, 0250)
    session.support ? supabase.rpc("log_access" as never, { p_kind: "view", p_entity: "support_session", p_label: "CampusTwin Support opened the institution's website" } as never) : null,
    // restricted for an unpaid or bounced payment (1024): read-only for everyone, enforced in the database; this only says so
    supabase.rpc("read_only_me" as never),
    // Google's or Microsoft's file icons, by how the institution signs in
    fileFamily(session.school.slug),
  ]);
  const ro = readOnly as { read_only?: boolean; staff?: boolean } | null;
  const institutions = ((inst ?? []) as { slug: string; name: string; role: string; school_id: number }[])
    .map((i) => ({ name: i.name, slug: i.slug, role: i.slug === session.school.slug ? String(session.role) : i.role, current: i.slug === session.school.slug }))
    // staff and parent at the same institution: one entry (the view switch handles the rest)
    .filter((i, n, all) => all.findIndex((j) => j.slug === i.slug) === n);
  // staff whose job is a position (exam cell, library, hostel...) are named by it, not by a base role
  const POSITION_LABEL: [string, string][] = [["governing", "Management"], ["exams_head", "Controller of Examinations"], ["exams_deputy", "Deputy Controller of Examinations"],
    ["exams_staff", "Exam section"], ["confidential", "Confidential section"], ["revaluation", "Revaluation"], ["finance_head", "Finance"], ["student_affairs", "Dean of Students"],
    ["hostel", "Warden"], ["librarian", "Librarian"], ["transport_head", "Transport"], ["erp_coordinator", "IT Coordinator"], ["accreditation", "IQAC"], ["medical_officer", "School nurse"],
    ["dean", "Dean"], ["dept_head", "Head of Department"]];
  const roleLabel = session.support ? "CampusTwin Support"
    : session.navRole === "support" || session.navRole === "management"
    ? (higherWords(POSITION_LABEL.find(([k]) => session.accessTypes.includes(k))?.[1] ?? "", session.school.edition) || (session.navRole === "management" ? "Management" : "Staff"))
    // transport staff who run transport are the in-charge, not a bus conductor
    : session.navRole === "transport" && session.transportHead ? (session.school.higherEd ? "Transport Manager" : "Transport in-charge")
    : t(`roles.${session.navRole}`);
  const university = session.isUniversityAdmin && session.university
    ? { name: session.university.name, activeCampusName: session.school.name }
    : null;
  // Twin Agent: real work with the AI in our own test institutions; on the demo also the prepared chat (Twin AI)
  const real = !!(await twinOn(session)), twin = real || (IS_SANDBOX_BUILD && (await sandboxReady()))
    ? { product: "campustwin" as const, role: String(session.navRole), edition: session.school.edition, who: session.fullName, place: session.school.name, real }
    : null;
  // the voice call (1175): only where our console switched it on
  const voice = await callOn(session), kids = voice && session.role === "guardian" ? await getMyChildren() : [], chosen = kids.length ? await chosenChildCookie() : null;
  const call = voice ? { me: session.userId, kids: kids.map((k) => ({ id: k.id, name: k.full_name })), child: kids.find((k) => k.id === chosen)?.id ?? kids[0]?.id ?? null, phone: await onPhone(), live: voice.test && !voice.ready } : null;
  return (
    <I18nProvider locale={locale} edition={session.school.edition}>
    <ClosedLinks modules={session.school.modules} />
    <AppShell name={session.fullName} photo={session.photo} gender={session.gender} role={session.navRole as NavRole} types={session.accessTypes} trim={trim} roleLabel={roleLabel} modules={session.school.modules} edition={session.school.edition} institutions={institutions} brand={{ name: session.school.name, place: session.school.place, logo: session.school.logoUrl, monogram: session.school.monogram }} university={university} unread={typeof unread === "number" ? unread : 0} talkName={session.school.talkName} talkHref={talkRedirect(host, session.school.talkHost, "/")} switchView={session.switchView} opsHref={session.opsAccess ? goOps() : null} away={session.role === "staff" && !session.support ? opsAway(session.opsAreas) : []} opsPages={session.role === "staff" && !session.support ? opsOnly(session.opsAreas) : undefined} slug={session.school.slug} twin={twin} call={call}>
      {session.support && (
        <div className="mb-5 rounded-[8px] bg-[#FFF8E1] px-4 py-2.5 text-[13px] text-ink-900">
          <b>CampusTwin Support access</b> until {new Date(session.support.expiresAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })} (IST), granted by {session.support.grantedBy}. You can do setup, roles and data import; every change is in the institution&apos;s access log.
        </div>
      )}
      {ro?.read_only && (
        <div role="alert" className="mb-5 rounded-[8px] bg-[#FCE8E6] px-4 py-2.5 text-[13px] text-ink-900">
          {ro.staff
            ? <><b>Read-only mode.</b> This institution&apos;s CampusTwin account is read-only until a payment to CampusTwin is settled. Everyone can still sign in and see everything, but no changes can be saved. Nothing has been deleted. The main admin can pay the invoice, or contact CampusTwin billing.</>
            : <><b>View-only for now.</b> You can see everything as usual, but changes can&apos;t be saved at the moment.</>}
        </div>
      )}
      {(officeMail as { warn?: boolean; message?: string } | null)?.warn && (
        <div role="alert" className="mb-4 rounded-sm border border-[#F2C94C] bg-[#FFF8E1] px-4 py-2.5 text-[13px] text-ink-900">
          <b>Use your institution&apos;s email for office work.</b> {(officeMail as { message?: string } | null)?.message}
        </div>
      )}
      <FileFamilyProvider family={family}>{children}</FileFamilyProvider>
    </AppShell>
    </I18nProvider>
  );
}
