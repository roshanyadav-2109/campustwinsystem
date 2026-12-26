import { notFound } from "next/navigation";
import { requireApprover } from "@/lib/context";
import { EmployeeRecord } from "../record";

export const metadata = { title: "Staff member" };

export default async function EmployeePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ added?: string; tab?: string }> }) {
  await requireApprover();
  const { id: raw } = await params;
  if (!/^\d+$/.test(raw)) notFound();
  const sp = await searchParams;
  return <EmployeeRecord employeeId={Number(raw)} tab={sp.tab} added={sp.added === "1"} />;
}
