import { getClassCarePlans } from "@/lib/data/medical";
import { EmergencyCardButton } from "@/components/medical/emergency-card";
import { StudentFace } from "@/ui/student-name";

// The class teacher's view of health (0260): only the emergency care plans of their
// own class, e.g. "Asthma: two puffs of inhaler, call the nurse". No medical history.
export async function CarePlansPanel() {
  const rows = await getClassCarePlans();
  if (!rows.length) return null;
  return (
    <section className="mb-6 rounded-sm border border-hair bg-surface p-4" aria-label="Care plans in my class">
      <div className="mb-2 text-[13px] font-semibold text-ink-900">Care plans in my class</div>
      <ul className="space-y-2 text-[13px]">
        {rows.map((r) => (
          <li key={r.student_id} className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <StudentFace id={r.student_id} name={r.student_name} /> <b>{r.student_name}</b>{r.blood_group ? <span className="text-ink-500"> blood {r.blood_group}</span> : null}
              {r.allergies && <div className="text-down">Allergies: {r.allergies}</div>}
              {r.plans.map((p, i) => <div key={i}><b>{p.name}</b>{p.instruction ? `: ${p.instruction}` : ""}</div>)}
            </div>
            <EmergencyCardButton studentId={r.student_id} label="Emergency card" />
          </li>
        ))}
      </ul>
    </section>
  );
}
