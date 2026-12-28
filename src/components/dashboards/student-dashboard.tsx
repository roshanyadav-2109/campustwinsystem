import type { Session } from "@/lib/session";
import { onPhone } from "@/phone/on-phone";
import { StudentPhoneHome } from "@/phone/home/student";
import { StudentHome } from "@/components/dashboards/student/student-home";

// The student's own record only: row security keeps every read to it. A phone gets its own home (src/phone/home). Chosen here, not with CSS, so only one of the two is read and sent.
export async function StudentDashboard({ session }: { session: Session }) {
  return (await onPhone()) ? <StudentPhoneHome session={session} /> : <StudentHome session={session} />;
}
