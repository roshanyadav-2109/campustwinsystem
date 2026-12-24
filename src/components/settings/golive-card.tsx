import Link from "@/components/ui/hover-link";
import { Bar, Icon, Sign } from "@/ui/kit";
import { roleCanOpen } from "@/lib/access";
import type { Session } from "@/lib/session";
import { canSetUp } from "@/lib/roles";
import { GoLiveDismiss } from "./golive-dismiss";

// "Get ready to go live" (0800, 1005): every step's state comes from one database read (public.golive_checklist; the console
// reads the same with core.golive_checklist_for). Each step links to the page that does it. The office, the main admin and the
// IT coordinator do every step themselves (can_set_up); anyone else is told who does it. It is the home of the main admin and
// the IT coordinator while steps are left (src/app/dashboard/page.tsx), and the Settings home for everyone who sees it.
export type GoLive = {
  higher_ed: boolean; dismissed: boolean;
  /** the account's official email domains (1005): office logins (office@, examcell@) need one, so it comes first */
  domains?: { done: boolean; count: number };
  can_set_up?: boolean; main_admin?: boolean;
  year: { done: boolean; name: string | null };
  details: { done: boolean; address: boolean; contact: boolean; logo: boolean };
  classes: { done: boolean; classes: number; sections: number; programmes: number };
  subjects: { done: boolean; count: number };
  staff: { done: boolean; count: number; teachers: number };
  students: { done: boolean; count: number };
  fees: { done: boolean; count: number; classes: number };
  timetable: { done: boolean; periods: number; sections: number };
  sign_in: { done: boolean; students?: number; domains?: number; parents?: number; signed_up?: number; codes?: number };
};

type Step = { key: string; title: string; note: string; done: boolean; href: string; action: string };

export function goLiveSteps(g: GoLive): Step[] {
  const he = g.higher_ed;
  const n = (v: number, one: string, many = `${one}s`) => `${v.toLocaleString("en-IN")} ${v === 1 ? one : many}`;
  const missing = [!g.details.address && "address", !g.details.contact && "phone or email", !g.details.logo && "logo"].filter(Boolean).join(", ");
  const domains = g.domains ?? { done: true, count: 0 };
  return [
    { key: "domains", title: "Official email domains", done: domains.done, href: "/dashboard/settings/official-email", action: "Add domains",
      note: domains.done ? `${n(domains.count, "domain")} set.`
        : "For example college.edu. Office logins need it, so it comes first." },
    { key: "details", title: "Institution details and logo", done: g.details.done, href: "/dashboard/settings/institution", action: "Add details",
      note: g.details.done ? "All in." : `Missing: ${missing}.` },
    { key: "year", title: "Academic year open", done: g.year.done, href: "/dashboard/settings/support", action: "Ask CampusTwin support",
      note: g.year.done ? `${g.year.name} is current.` : "No current year. CampusTwin support opens the first one." },
    { key: "classes", title: he ? "Programmes, programme years and sections" : "Classes and sections", done: g.classes.done,
      href: he ? "/dashboard/settings/programmes" : "/dashboard/settings/classes", action: he ? "Add programmes" : "Add classes",
      note: he ? `${n(g.classes.programmes, "programme")}, ${n(g.classes.classes, "programme year")}, ${n(g.classes.sections, "section")}.`
        : `${n(g.classes.classes, "class", "classes")}, ${n(g.classes.sections, "section")}.` },
    { key: "subjects", title: he ? "Courses in each programme" : "Subjects for each class", done: g.subjects.done,
      href: he ? "/dashboard/settings/programmes" : "/dashboard/settings/classes", action: he ? "Add courses" : "Add subjects",
      note: he ? n(g.subjects.count, "course") + "." : n(g.subjects.count, "subject") + "." },
    { key: "staff", title: "Staff added", done: g.staff.done, href: "/dashboard/settings/teachers", action: "Add staff",
      note: `${n(g.staff.count, "staff member")}, ${n(g.staff.teachers, "teacher")}.` },
    { key: "students", title: "Students added", done: g.students.done, href: "/dashboard/settings/import", action: "Import students",
      note: g.year.done ? `${n(g.students.count, "student")} this year.` : "Open a year first." },
    { key: "fees", title: "Fee structure", done: g.fees.done, href: "/dashboard/settings/fees", action: "Set fees",
      note: g.fees.done ? `Amounts set for ${n(g.fees.classes, he ? "programme year" : "class", he ? "programme years" : "classes")}.` : "No fee amounts yet." },
    { key: "timetable", title: "Timetable", done: g.timetable.done, href: "/dashboard/schedule/generate", action: "Make the timetable",
      note: g.timetable.done ? `${n(g.timetable.periods, "period")} across ${n(g.timetable.sections, "section")}.` : "No periods yet." },
    he
      ? { key: "sign_in", title: "Students' sign-in set up", done: g.sign_in.done, href: "/dashboard/settings/sign-in", action: "Set up sign-in",
          note: `${n(g.sign_in.students ?? 0, "student")} can sign in${g.sign_in.domains ? `; ${n(g.sign_in.domains, "email domain")} allowed` : ""}.` }
      : { key: "sign_in", title: "Parents invited", done: g.sign_in.done, href: "/dashboard/settings/parent-codes", action: "Invite parents",
          note: `${(g.sign_in.signed_up ?? 0).toLocaleString("en-IN")} of ${(g.sign_in.parents ?? 0).toLocaleString("en-IN")} parents signed up; ${n(g.sign_in.codes ?? 0, "code")} given out.` },
  ];
}

/** The set-up list: what is left, in order, each step opening the page that does it. Steps already done are one press away. */
export function GoLiveCard({ data, session, title = "Still to set up" }: { data: GoLive; session: Session; title?: string }) {
  const steps = goLiveSteps(data);
  const can = (href: string) => roleCanOpen(session.navRole, href, session.school.modules, session.school.edition, session.accessTypes);
  // who does a step this person cannot open: they set up themselves, else the people who can
  const sets = data.can_set_up === true || canSetUp(session);
  const who = sets ? "CampusTwin support can help." : "The main admin or the IT coordinator does this.";
  const left = steps.filter((s) => !s.done), done = steps.filter((s) => s.done);
  const list = (of: Step[]) => (
    <ol className={of.length < 3 ? "flex flex-wrap gap-2 [&>li]:min-w-[300px]" : "grid gap-2 sm:grid-cols-2 xl:grid-cols-3"}>
      {of.map((s) => {
        const inner = (
          <>
            {s.done && <Sign kind="ok" label="Done" size={20} />}
            <span className="min-w-0 flex-1 text-[14px] font-semibold leading-5">{s.title}<span className="mt-0.5 block text-[12.5px] font-normal leading-[17px]">{s.note}{!can(s.href) && !s.done && ` ${who}`}</span></span>
          </>
        );
        const box = "flex h-full min-h-[64px] items-center gap-3 rounded-[8px] bg-white px-4 py-3 text-ink-900";
        return (
          <li key={s.key}>
            {can(s.href)
              ? <Link prefetch={false} href={s.href} title={s.done ? undefined : s.action} className={`${box} transition-colors hover:bg-[var(--k-over)]`}>{inner}<Icon name="caret-right" size={12} /></Link>
              : <div className={box}>{inner}</div>}
          </li>
        );
      })}
    </ol>
  );
  return (
    <section aria-label={title} className={`mb-9 rounded-[8px] bg-panel p-4 lg:px-6 lg:pb-6 lg:pt-5 ${left.length < 3 ? "w-fit max-w-full" : ""}`}>
      <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2">
        <h2 className="t-h2 text-ink-900">{title}</h2>
        <Bar pct={(done.length / steps.length) * 100} label={`${done.length} of ${steps.length} done`} width={140} />
        <span className="text-[14px] tabular text-ink-900">{done.length} of {steps.length} done</span>
        <span className="ml-auto"><GoLiveDismiss /></span>
      </div>
      {list(left)}
      {done.length > 0 && (
        <details className="mt-4">
          <summary className="w-fit cursor-pointer text-[14px] font-semibold text-ink-900">Done already</summary>
          <div className="mt-3">{list(done)}</div>
        </details>
      )}
    </section>
  );
}
