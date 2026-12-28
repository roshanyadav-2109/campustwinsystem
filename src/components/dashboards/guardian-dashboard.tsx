import type { Session } from "@/lib/session";
import { onPhone } from "@/phone/on-phone";
import { ParentPhoneHome } from "@/phone/home/parent";
import { ParentHome } from "@/components/dashboards/parent/parent-home";

// A parent reads only their own children (row security), one child at a time. A phone gets its own home (src/phone/home). Chosen here, not with CSS, so only one of the two is read and sent.
export async function GuardianDashboard({ session }: { session: Session }) {
  return (await onPhone()) ? <ParentPhoneHome session={session} /> : <ParentHome session={session} />;
}
