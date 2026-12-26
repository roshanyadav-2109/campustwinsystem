"use client";
import { useEffect } from "react";
import { useChosenChild, setChosenChild, withChild, CHILD_KEY } from "@/lib/chosen-child";
import { Card, Chip, Face, Btn } from "@/ui/parts";
import type { ReceiptData } from "@/components/fees/shared";
import type { FamilyExtras } from "@/components/dashboards/family-data";
import { FamilySummary, DaysCard, HomeworkCard, MarksCard } from "@/components/dashboards/family-parts";

// The parent's home (0252 guardian_home): the chosen child's attendance, fees, homework and marks. A parent with
// several children switches between them with the tabs; the choice is remembered and follows them to other pages.
export type ChildHome = {
  id: number; name: string; gender?: string | null; photo?: string | null; section: string | null; roll: number | null;
  fee_due: number; fee_next: string | null;
  attendance: "present" | "absent" | "late" | null;
  homework: { id: number; title: string; subject: string; due: string; done: boolean }[];
};

const EMPTY: FamilyExtras = { attPct: null, attPresent: 0, attTotal: 0, days: [], exam: null, marks: [], avg: null, band: null, prevExam: null, prevAvg: null };
const TODAY: Record<string, { tone: "ok" | "bad" | "neutral"; label: string }> = {
  present: { tone: "ok", label: "Present" }, absent: { tone: "bad", label: "Absent" }, late: { tone: "neutral", label: "Late" },
};

export function GuardianHome({ kids, extras = {}, today, feesOn, online = false, healthOn = false, higherEd = false, receipts = {}, apaar = {}, apaarLabel = "APAAR ID", events }: {
  kids: ChildHome[]; extras?: Record<number, FamilyExtras>; today: string; feesOn: boolean; online?: boolean; healthOn?: boolean; higherEd?: boolean;
  receipts?: Record<number, ReceiptData>; apaar?: Record<number, string | null>; apaarLabel?: string; events?: React.ReactNode;
}) {
  // the choice is kept in this browser and follows the parent to the other pages (menu, phone bar, home links)
  const saved = useChosenChild();
  const c = kids.find((k) => k.id === saved) ?? kids[0];
  // nothing chosen yet, or a child who isn't this parent's (another parent used this browser): the child shown here
  // becomes the chosen one, so the menu and links open the same child
  useEffect(() => {
    // read the browser's copy directly: during the first render the stored choice isn't loaded yet
    let stored = 0;
    try { stored = Number(localStorage.getItem(CHILD_KEY)); } catch { /* storage unavailable */ }
    if (kids[0] && !kids.some((k) => k.id === stored)) setChosenChild(kids[0].id);
  }, [kids]);
  if (!c) return null;
  const x = extras[c.id] ?? EMPTY;
  const q = `?child=${c.id}`;
  const now = c.attendance ? TODAY[c.attendance] : { tone: "neutral" as const, label: "Not marked" };
  const id = apaar[c.id];
  const homeworkDue = c.homework.filter((h) => !h.done).length;

  // arrow keys move between the child tabs
  const onTabKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    const i = kids.findIndex((k) => k.id === c.id);
    const next = kids[(i + (e.key === "ArrowRight" ? 1 : kids.length - 1)) % kids.length];
    setChosenChild(next.id);
    (e.currentTarget.querySelector(`[data-child="${next.id}"]`) as HTMLElement | null)?.focus();
  };

  return (
    <div className="flex flex-col gap-5">
      <header className="flex min-h-8 flex-wrap items-center justify-end gap-x-4 gap-y-3">
        <h1 className="sr-only">Home</h1>
        <div className="flex flex-wrap items-center gap-2">
          <Btn href={withChild("/dashboard/progress", c.id)}>Progress</Btn>
          {/* a college parent doesn't apply leave (the student does); colleges have Results, schools report cards */}
          {!higherEd && <Btn href="/dashboard/leave">Apply leave</Btn>}
          <Btn href={higherEd ? "/dashboard/results" : "/dashboard/report-cards"}>{higherEd ? "Results" : "Report card"}</Btn>
          {healthOn && <Btn href={`/dashboard/health${q}`}>Health</Btn>}
          <Btn href="/dashboard/new-request">New request</Btn>
        </div>
      </header>

      {kids.length > 1 && (
        <div className="ct-tabs overflow-x-auto" role="tablist" aria-label="Choose a child" onKeyDown={onTabKey}>
          {kids.map((k) => (
            <button key={k.id} type="button" role="tab" data-child={k.id} aria-selected={k.id === c.id} tabIndex={k.id === c.id ? 0 : -1}
              onClick={() => setChosenChild(k.id)} className="ct-tab inline-flex shrink-0 items-center gap-2 whitespace-nowrap">
              <Face name={k.name} photo={k.photo} gender={k.gender} official={false} size={24} still />{k.name.split(" ")[0]}
            </button>
          ))}
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-12">
        <div className="flex lg:col-span-4">
          <Card className="w-full">
            <div className="flex items-center gap-4">
              <Face name={c.name} photo={c.photo} gender={c.gender} official={false} size={56} />
              <div className="min-w-0">
                <div className="truncate text-[16px] font-bold text-[var(--ct-text)]">{c.name}</div>
                <div className="mt-1 flex flex-wrap gap-x-3 text-[14px] text-[var(--ct-muted)]">
                  {c.section && <span>{c.section}</span>}
                  {c.roll != null && <span>Roll {c.roll}</span>}
                </div>
              </div>
            </div>
            <dl className="mt-5 grid grid-cols-[auto_1fr] items-center gap-x-6 gap-y-3 text-[14px]">
              <dt className="text-[var(--ct-muted)]">Today</dt>
              <dd><Chip tone={now.tone}>{now.label}</Chip></dd>
              <dt className="text-[var(--ct-muted)]">{apaarLabel}</dt>
              <dd className="tabular-nums text-[var(--ct-text)]">{id ? id.replace(/(\d{4})(?=\d)/g, "$1 ") : "Ask the office"}</dd>
            </dl>
          </Card>
        </div>
        <div className="flex lg:col-span-8">
          <FamilySummary today={today} attPct={x.attPct} attPresent={x.attPresent} attTotal={x.attTotal} attHref={`/dashboard/attendance${q}`}
            fee={feesOn ? { due: c.fee_due, next: c.fee_next, href: `/dashboard/fees${q}`, online, receipt: receipts[c.id] ?? null } : null}
            homeworkDue={homeworkDue} homeworkHref={`/dashboard/homework${q}`}
            result={{ avg: x.avg, band: x.band, exam: x.exam, href: `/dashboard/progress${q}` }} />
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-12">
        <div className="flex lg:col-span-8"><DaysCard days={x.days} href={`/dashboard/attendance${q}`} /></div>
        <div className="flex lg:col-span-4">{events}</div>
      </div>

      <div className="grid gap-5 lg:grid-cols-12">
        <div className="flex lg:col-span-6"><HomeworkCard items={c.homework} today={today} href={`/dashboard/homework${q}`} /></div>
        <div className="flex lg:col-span-6"><MarksCard marks={x.marks} exam={x.exam} href={`/dashboard/progress${q}`} /></div>
      </div>
    </div>
  );
}
