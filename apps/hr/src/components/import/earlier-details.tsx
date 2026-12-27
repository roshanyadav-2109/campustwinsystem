import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { DetailsForm } from "./details-form";

// What a person's record held in the earlier software and we have no field of our own for. Row rules decide who sees which.
export async function EarlierDetails({ employeeId, canEdit }: { employeeId: number; canEdit: boolean }) {
  const { db, org } = await getCtx();
  const { data } = await loose(db).from("employee_detail").select("id, heading, value").eq("org_id", org.id).eq("employee_id", employeeId).order("id").limit(400);
  const rows = (data ?? []) as { id: number; heading: string; value: string }[];
  return rows.length ? <DetailsForm employeeId={employeeId} rows={rows} canEdit={canEdit} /> : null;
}
