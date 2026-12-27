// The health room today: what waits, the visits so far and the children with a care plan. On the nurse's home and, with the
// medicines, on the health room page.
import { StudentName } from "@/ui/student-name";
import { getHealthRoomToday } from "@/lib/data/medical";
import { HealthRoomButtons } from "@/components/medical/health-room";
import { FactBlocks, None, Records } from "@/components/student/record-list";
import { PageHead } from "@/ui/parts";
import { Icon } from "@/ui/kit";

// India time, written out by hand so server and browser agree
const hhmm = (iso: string) => { const d = new Date(new Date(iso).getTime() + 5.5 * 3600_000); const h = d.getUTCHours(); return `${h % 12 || 12}:${String(d.getUTCMinutes()).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`; };

export async function HealthRoomHome({ page, bare, children }: { /** the health room page itself: its title and the medicines */ page?: boolean; /** the nurse's home, which has the title and the buttons already */ bare?: boolean; children?: React.ReactNode }) {
  const t = await getHealthRoomToday();
  if (!t) return <>{page && <PageHead title="Health room" />}<None>The health room is for the school nurse.</None>{children}</>;
  return (
    <div>
      {page ? <PageHead title="Health room"><HealthRoomButtons /></PageHead> : !bare && <div className="mb-5 flex flex-wrap items-center gap-2"><h2 className="t-h2 mr-auto text-ink-900">Health room today</h2><HealthRoomButtons /></div>}
      <FactBlocks facts={[["Medicines to give", t.medicines_due], ["Visits today", `${t.visits_today}${t.sent_home_today ? `, ${t.sent_home_today} sent home` : ""}`], ["Vaccines due in 30 days", t.vaccines_due], ["No checkup in a year", t.checkups_due]]} />
      {t.fitness_expiring > 0 && <p className="kc-warn mb-5"><Icon name="warning-circle" size={18} />Sports fitness ends soon for {t.fitness_expiring} {t.fitness_expiring === 1 ? "student" : "students"}</p>}
      <div className="space-y-9">
        {children}
        <Records art="no-health-visits" label="Visits today" title="Visits today" none="No visits yet today."
          columns={[{ label: "Time", width: "11%" }, { label: "Student", width: "22%" }, { label: "Class", width: "12%" }, { label: "What was wrong" }, { label: "What was done", width: "24%" }, { label: "Went", width: "13%" }]}
          rows={t.today.map((v, i) => ({ id: i, name: v.name, href: `/dashboard/health-room/${v.student_id}`, cells: [hhmm(v.at), <StudentName key="n" id={v.student_id} name={v.name} />, v.class, v.complaint, v.action ?? "", v.sent_home ? <span key="h" className="kc-word"><Icon name="home" size={16} />Home</span> : "Back to class"] }))} />
        <Records label="Children with a care plan" title="Children with a care plan" none="No care plans yet." size={10} search={t.plans.length > 10 ? "Name or condition" : undefined}
          columns={[{ label: "Student", width: "28%" }, { label: "Class", width: "16%" }, { label: "Conditions" }]}
          rows={t.plans.map((p) => ({ id: p.student_id, name: p.name, find: p.conditions, href: `/dashboard/health-room/${p.student_id}`, cells: [<StudentName key="n" id={p.student_id} name={p.name} />, p.class, p.conditions] }))} />
      </div>
    </div>
  );
}
