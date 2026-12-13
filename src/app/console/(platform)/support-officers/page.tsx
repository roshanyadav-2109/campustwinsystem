import { redirect } from "next/navigation";

// Replaced by the Team page (1001): people, roles, invites and assigned institutions in one place.
export default function Moved() {
  redirect("/console/team");
}
