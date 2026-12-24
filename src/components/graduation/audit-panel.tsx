// The student's own degree audit, in words and figures. The graduation office's list is in ./audit-desk.tsx.
import { StatusDot, num } from "@/components/graduation/bits";
import type { AuditRow } from "@/app/dashboard/graduation/actions";

export function AuditDetail({ r }: { r: AuditRow }) {
  return (
    <div className="grid gap-4 text-[13px] sm:grid-cols-3">
      <div>
        <div className="mb-1 font-semibold text-ink-900">Credits by category</div>
        {r.categories.length ? r.categories.map((c) => c.match === "entry" ? (
          // lateral entry exemption or transferred credits (0940): counted in the total, nothing required
          <div key={c.name} className="flex justify-between gap-3 py-0.5 text-ink-700"><span>{c.name}</span><span className="tabular-nums">{num(c.earned)} credits</span></div>
        ) : (
          <div key={c.name} className="flex justify-between gap-3 py-0.5"><span>{c.name}</span>
            <span className="tabular-nums">{num(c.earned)} of {num(c.required)} {Number(c.earned) >= Number(c.required) ? <StatusDot tone="ok">met</StatusDot> : <StatusDot tone="warn">short</StatusDot>}</span></div>
        )) : <p className="text-ink-500">No categories set.</p>}
      </div>
      <div>
        <div className="mb-1 font-semibold text-ink-900">Compulsory courses not passed</div>
        {r.missing_courses.length ? r.missing_courses.map((c) => <div key={c.course_id}>{c.code} {c.name}</div>) : <p className="text-ink-500">None.</p>}
      </div>
      <div>
        <div className="mb-1 font-semibold text-ink-900">Other conditions</div>
        {r.extras.length ? r.extras.map((x) => <div key={x.id} className="flex justify-between gap-3 py-0.5"><span>{x.label}</span>{x.met ? <StatusDot tone="ok">Met</StatusDot> : <StatusDot tone="warn">Not met</StatusDot>}</div>) : <p className="text-ink-500">None.</p>}
        {r.min_cgpa != null && <div className="mt-2 text-ink-500">Minimum CGPA {r.min_cgpa}</div>}
        {/* the award title: with research or a minor where the programme uses NEP options (0956) */}
        {r.degree_title && <div className="mt-2 text-ink-500">Award: {r.degree_title}</div>}
      </div>
    </div>
  );
}
