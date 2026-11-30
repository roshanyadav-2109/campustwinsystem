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
  return (
    <>
      <EmployeeRecord employeeId={employeeId} tab={(await searchParams).tab} self />
      <p className="mt-6 text-[13px] text-cx-muted">
        Everything held about you, as a file:{" "}
        <a href="/api/data-export?employee=me&format=json" className="font-medium text-cx-link hover:underline">download as JSON</a>{" or "}
        <a href="/api/data-export?employee=me&format=csv" className="font-medium text-cx-link hover:underline">as a spreadsheet</a>. Each download is recorded in the access log.
      </p>
    </>
  );
}
