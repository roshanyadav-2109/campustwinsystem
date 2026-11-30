import { redirect } from "next/navigation";
import { getCtx } from "@/lib/context";
import { EmployeeRecord } from "../employees/record";

export const metadata = { title: "My profile" };

// The signed-in person's own record: contact details they may keep up to date,
// masked statutory details with a way to ask HR for a change, their service
// book, documents and letters.
export default async function Profile({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { employeeId } = await getCtx();
  if (!employeeId) redirect("/home");
  return <EmployeeRecord employeeId={employeeId} tab={(await searchParams).tab} self />;
}
