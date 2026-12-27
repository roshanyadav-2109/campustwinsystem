import { untyped } from "@/lib/data/schedule";

// Details kept from the institution's earlier software (1149). Read with the signed-in person's own access: the database
// decides who sees which. canEdit: only the office may correct or remove one.
export type ExtraDetail = { id: number; entry: string; heading: string; value: string };

export async function extrasOf(column: "student_id" | "staff_id", id: number): Promise<ExtraDetail[]> {
  const db = await untyped();
  const { data } = await db.from("ct_extra").select("id, entry, heading, value").eq(column, id).order("entry").order("id").limit(1000);
  return (data ?? []) as ExtraDetail[];
}
