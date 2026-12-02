import Link from "@/components/ui/hover-link";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { roleCanOpen } from "@/lib/access";
import type { Session } from "@/lib/session";
import { GoLiveDismiss } from "./golive-dismiss";

// "Get ready to go live" on the Settings home (0800): every step's state comes from one database read
// (public.golive_checklist). Each step links to the page that does it, when this person can open that page.
export type GoLive = {
  higher_ed: boolean; dismissed: boolean;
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

type Step = { key: string; title: string; note: string; done: boolean; href: string };

export function goLiveSteps(g: GoLive): Step[] {
  const he = g.higher_ed;
  const n = (v: number, one: string, many = `${one}s`) => `${v.toLocaleString("en-IN")} ${v === 1 ? one : many}`;
  const missing = [!g.details.address && "address", !g.details.contact && "phone or email", !g.details.logo && "logo"].filter(Boolean).join(", ");
  return [
    { key: "details", title: "Institution details and logo", done: g.details.done, href: "/dashboard/settings/institution",
      note: g.details.done ? "Name, address, contact and logo are in." : `Still missing: ${missing}.` },
    { key: "year", title: "Academic year open", done: g.year.done, href: "/dashboard/settings/support",
      note: g.year.done ? `${g.year.name} is the current year.` : "No year is current. CampusTwin support opens the first year." },
    { key: "classes", title: he ? "Programmes, programme years and sections" : "Classes and sections", done: g.classes.done,
      href: he ? "/dashboard/settings/programmes" : "/dashboard/settings/classes",
      note: he ? `${n(g.classes.programmes, "programme")}, ${n(g.classes.classes, "programme year")}, ${n(g.classes.sections, "section")}.`
        : `${n(g.classes.classes, "class", "classes")}, ${n(g.classes.sections, "section")}.` },
    { key: "subjects", title: he ? "Courses in each programme" : "Subjects for each class", done: g.subjects.done,
      href: he ? "/dashboard/settings/programmes" : "/dashboard/settings/classes",
      note: he ? `${n(g.subjects.count, "course")} placed in programmes.` : `${n(g.subjects.count, "subject")} given to classes.` },
    { key: "staff", title: "Staff added", done: g.staff.done, href: "/dashboard/settings/teachers",
      note: `${n(g.staff.count, "staff member")}, ${n(g.staff.teachers, "teacher")}.` },
    { key: "students", title: "Students imported", done: g.students.done, href: "/dashboard/settings/import",
      note: g.year.done ? `${n(g.students.count, "student")} on the rolls this year.` : "Open a year first." },
    { key: "fees", title: "Fee structure", done: g.fees.done, href: "/dashboard/settings/fees",
      note: g.fees.done ? `Amounts set for ${n(g.fees.classes, he ? "programme year" : "class", he ? "programme years" : "classes")}.` : "No fee amounts for this year yet." },
    { key: "timetable", title: "Timetable", done: g.timetable.done, href: "/dashboard/schedule/generate",
      note: g.timetable.done ? `${n(g.timetable.periods, "period")} across ${n(g.timetable.sections, "section")}.` : "No periods on the timetable this year." },
    he
      ? { key: "sign_in", title: "Students' sign-in set up", done: g.sign_in.done, href: "/dashboard/settings/sign-in",
          note: `${n(g.sign_in.students ?? 0, "student")} with a sign-in${g.sign_in.domains ? `; ${n(g.sign_in.domains, "email domain")} allowed` : ""}.` }
      : { key: "sign_in", title: "Parents invited", done: g.sign_in.done, href: "/dashboard/settings/parent-codes",
          note: `${n(g.sign_in.signed_up ?? 0, "parent")} signed up of ${(g.sign_in.parents ?? 0).toLocaleString("en-IN")}; ${n(g.sign_in.codes ?? 0, "parent code")} given out.` },
  ];
}

export function GoLiveCard({ data, session }: { data: GoLive; session: Session }) {
  const steps = goLiveSteps(data);
  const done = steps.filter((s) => s.done).length;
  const can = (href: string) => roleCanOpen(session.navRole, href, session.school.modules, session.school.edition, session.accessTypes);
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
                <Link prefetch={false} href={s.href} className="shrink-0 text-[13px] font-medium text-[#0F6CBD] hover:underline">{s.done ? "Open" : "Set up"}</Link>
              ) : (
                <span className="shrink-0 text-[12px] text-ink-500">{s.done ? "" : "Ask the office"}</span>
              )}
            </li>
          ))}
        </ol>
      </CardBody>
    </Card>
  );
}
