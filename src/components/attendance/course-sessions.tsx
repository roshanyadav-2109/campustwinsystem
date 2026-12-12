// Per course: the student's percentage next to the class average, and every lecture or period with the topic taught (migration 0995).
export type SessionCourse = { subject_id: number; subject: string; held: number; attended: number; pct: number | null; class_pct: number | null; class_n: number | null };
export type SessionRow = { subject_id: number; on_date: string; period: number | null; status: string; part: string | null; start: string | null; end: string | null; topic: string | null; summary: string | null };
export type CourseSessionsData = { courses: SessionCourse[]; sessions: SessionRow[]; from?: string; to?: string };

const word: Record<string, string> = { present: "Present", absent: "Absent", late: "Late", leave: "Leave", holiday: "Holiday" };
const tone: Record<string, string> = { present: "text-up", late: "text-up", absent: "text-down", leave: "text-ink-700", holiday: "text-ink-700" };
const day = (iso: string) => new Date(`${iso}T00:00:00+05:30`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "Asia/Kolkata" });

export function CourseSessions({ data, minimum }: { data: CourseSessionsData | null; minimum?: number }) {
  if (!data || data.courses.length === 0) return null;
  return (
    <section className="space-y-2" aria-label="Attendance by course and session">
      <h2 className="text-[15px] font-bold text-ink-900">Course by course</h2>
      <p className="text-[12px] text-ink-500">Your percentage and the class average (everyone in your section who takes the course; only the average is shown). Open a course to see each class and what was taught.</p>
      {data.courses.map((c) => {
        const rows = data.sessions.filter((s) => s.subject_id === c.subject_id);
        const below = minimum != null && c.pct != null && c.pct < minimum;
        return (
          <details key={c.subject_id} className="rounded-sm border border-hair bg-surface">
            <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-x-6 gap-y-1 px-4 py-3 text-[14px]">
              <span className="font-semibold text-ink-900">{c.subject}</span>
              <span className="flex flex-wrap items-center gap-x-5 text-[13px] text-ink-700">
                <span>You <b className={below ? "text-down" : "text-ink-900"}>{c.pct != null ? `${c.pct}%` : "-"}</b> <span className="text-ink-500">({c.attended} of {c.held})</span></span>
                {c.class_pct != null && <span>Class average <b className="text-ink-900">{c.class_pct}%</b> <span className="text-ink-500">({c.class_n} students)</span></span>}
              </span>
            </summary>
            <div className="overflow-x-auto border-t border-hair">
              <table className="w-full min-w-[560px] text-left text-[13px]">
                <thead className="text-[12px] text-ink-500"><tr><th className="px-4 py-2 font-medium">Date</th><th className="px-2 py-2 font-medium">Time</th><th className="px-2 py-2 font-medium">Status</th><th className="px-2 py-2 font-medium">Topic taught</th></tr></thead>
                <tbody>
                  {rows.map((s, i) => (
                    <tr key={i} className="border-t border-hair align-top">
                      <td className="whitespace-nowrap px-4 py-2 text-ink-900">{day(s.on_date)}</td>
                      <td className="whitespace-nowrap px-2 py-2 text-ink-700">{s.start ? `${s.start}${s.end ? ` to ${s.end}` : ""}` : s.period ? `Period ${s.period}` : ""}{s.part ? ` · ${s.part}` : ""}</td>
                      <td className={`whitespace-nowrap px-2 py-2 font-medium ${tone[s.status] ?? "text-ink-700"}`}>{word[s.status] ?? s.status}</td>
                      <td className="px-2 py-2 text-ink-900">{s.topic || s.summary ? <>{s.topic}{s.topic && s.summary ? ". " : ""}<span className="text-ink-700">{s.summary}</span></> : <span className="text-ink-500">Not recorded</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        );
      })}
    </section>
  );
}
