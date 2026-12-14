import Link from "@/components/ui/hover-link";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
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
      note: domains.done ? `${n(domains.count, "domain")} set. Office logins (office@, examcell@ ...) use them.`
        : "Add your institution's own email domain first (for example college.edu): office and exam-cell logins need it." },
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

export function GoLiveCard({ data, session }: { data: GoLive; session: Session }) {
  const steps = goLiveSteps(data);
  const done = steps.filter((s) => s.done).length;
  const can = (href: string) => roleCanOpen(session.navRole, href, session.school.modules, session.school.edition, session.accessTypes);
  // who does a step this person cannot open: they set up themselves, else the people who can
  const sets = data.can_set_up === true || canSetUp(session);
  const who = sets ? "CampusTwin support can help" : "The main admin or the IT coordinator does this";
  return (
    <Card>
      <CardHeader eyebrow="Get ready to go live" title={`${done} of ${steps.length} done`} action={<GoLiveDismiss />} />
      <CardBody className="p-0">
        <ol>
          {steps.map((s, i) => (
            <li key={s.key} className={`flex items-start gap-3 px-4 py-3 ${i ? "border-t border-hair" : ""}`}>
              <span aria-hidden className={`mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[12px] font-semibold ${s.done ? "bg-up-soft text-up" : "border border-hair text-ink-500"}`}>
                {s.done ? "✓" : i + 1}
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-[14px] font-semibold text-ink-900">
                  {s.title}<span className="sr-only">{s.done ? " (done)" : " (not done)"}</span>
                </div>
                <div className="text-[13px] text-ink-700">{s.note}</div>
              </div>
              {can(s.href) ? (
                <Link prefetch={false} href={s.href} className="shrink-0 text-[13px] font-medium text-[#2a5ee0] hover:underline">{s.done ? "Open" : s.action}</Link>
              ) : (
                <span className="shrink-0 text-[12px] text-ink-500">{s.done ? "" : who}</span>
              )}
            </li>
          ))}
        </ol>
      </CardBody>
    </Card>
  );
}
