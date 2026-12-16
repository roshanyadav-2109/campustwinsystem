import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { Section } from "@/components/console/ui";

// The institution's "Get ready to go live" checklist as our Onboarding and Customer success people see it (owner, 13 Dec 2026):
// the same steps the main admin and the IT coordinator work through in CampusTwin (Settings), read with the service role
// through core.golive_checklist_for(school) (1005). Only counts and done / not done; no personal data.
type Step = { done: boolean } & Record<string, unknown>;
export type Checklist = Record<string, Step | boolean | null> & { higher_ed?: boolean };

const STEPS: { key: string; title: (he: boolean) => string; note?: (s: Step, he: boolean) => string }[] = [
  { key: "domains", title: () => "Official email domains", note: (s) => `${Number(s.count ?? 0)} domain${Number(s.count) === 1 ? "" : "s"}` },
  { key: "details", title: () => "Institution details and logo",
    note: (s) => s.done ? "All in" : `Missing: ${[!s.address && "address", !s.contact && "phone or email", !s.logo && "logo"].filter(Boolean).join(", ")}` },
  { key: "year", title: () => "Academic year open", note: (s) => (s.name ? String(s.name) : "No current year") },
  { key: "classes", title: (he) => (he ? "Programmes, years and sections" : "Classes and sections"),
    note: (s, he) => `${he ? `${Number(s.programmes ?? 0)} programmes, ` : ""}${Number(s.classes ?? 0)} ${he ? "years" : "classes"}, ${Number(s.sections ?? 0)} sections` },
  { key: "subjects", title: (he) => (he ? "Courses in each programme" : "Subjects for each class"), note: (s) => `${Number(s.count ?? 0)}` },
  { key: "staff", title: () => "Staff added", note: (s) => `${Number(s.count ?? 0)} staff, ${Number(s.teachers ?? 0)} teachers` },
  { key: "students", title: () => "Students added", note: (s) => `${Number(s.count ?? 0)} this year` },
  { key: "fees", title: () => "Fee structure", note: (s) => (s.done ? `${Number(s.classes ?? 0)} with amounts` : "No amounts yet") },
  { key: "timetable", title: () => "Timetable", note: (s) => `${Number(s.periods ?? 0)} periods` },
  { key: "sign_in", title: (he) => (he ? "Students' sign-in" : "Parents invited"),
    note: (s, he) => (he ? `${Number(s.students ?? 0)} students can sign in` : `${Number(s.signed_up ?? 0)} of ${Number(s.parents ?? 0)} parents signed up`) },
];

async function checklistFor(schoolId: number): Promise<Checklist | null> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (createAdminClient() as any).schema("core").rpc("golive_checklist_for", { p_school: schoolId });
  return error || !data ? null : (data as Checklist);
}

/** One institution (or each campus of a university): how far its set-up has got. */
export async function GoliveProgress({ campuses }: { campuses: { id: number; name: string }[] }) {
  if (!campuses.length) return null;
  const lists = await Promise.all(campuses.map(async (c) => ({ ...c, g: await checklistFor(c.id) })));
  if (lists.every((l) => !l.g)) return null;
  return (
    <Section title="Set-up progress" desc="The institution's own &quot;Get ready to go live&quot; checklist in CampusTwin (Settings), done by its main admin or IT coordinator.">
      <ChecklistView lists={lists} />
    </Section>
  );
}

/** The checklist steps of one or more campuses, from checklists already read (the onboarding tracker keeps them, 1020). */
export function ChecklistView({ lists }: { lists: { id: number; name: string; g: Checklist | null }[] }) {
  return (
      <div className="space-y-5">
        {lists.map(({ id, name, g }) => {
          if (!g) return null;
          const he = !!g.higher_ed;
          const steps = STEPS.filter((d) => g[d.key] && typeof g[d.key] === "object").map((d) => ({ d, s: g[d.key] as Step }));
          const done = steps.filter((x) => x.s.done).length;
          const pct = steps.length ? Math.round((done / steps.length) * 100) : 0;
          return (
            <div key={id}>
              <div className="flex items-baseline justify-between gap-3">
                <p className="text-[14px] font-semibold text-cx-text">{lists.length > 1 ? name : `${done} of ${steps.length} steps done`}</p>
                <p className="text-[13px] tabular-nums text-cx-muted">{lists.length > 1 ? `${done} of ${steps.length}` : `${pct}%`}</p>
              </div>
              <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-cx-raised" role="progressbar" aria-valuemin={0} aria-valuemax={steps.length} aria-valuenow={done} aria-label={`${name}: set-up steps done`}>
                <div className="h-full rounded-full bg-cx-text" style={{ width: `${pct}%` }} />
              </div>
              <ol className="mt-3 grid gap-x-6 gap-y-1 sm:grid-cols-2">
                {steps.map(({ d, s }, i) => (
                  <li key={d.key} className="flex items-start gap-2 text-[13px]">
                    <span aria-hidden className={`mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold ${s.done ? "bg-cx-text text-white" : "border border-cx-line-strong text-cx-muted"}`}>{s.done ? "✓" : i + 1}</span>
                    <span className="min-w-0"><span className="text-cx-text">{d.title(he)}</span><span className="sr-only">{s.done ? " (done)" : " (not done)"}</span>
                      {d.note && <span className="text-cx-muted"> · {d.note(s, he)}</span>}</span>
                  </li>
                ))}
              </ol>
              {g.dismissed === true && <p className="mt-2 text-[12.5px] text-cx-muted">The institution has hidden this checklist on its side.</p>}
            </div>
          );
        })}
      </div>
  );
}
