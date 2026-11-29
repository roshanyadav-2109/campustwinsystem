"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

// University-wide tests: send a test to campuses (and re-sync), the combined summary; a campus sets its copy.
type R = { ok: true; message?: string } | { ok: false; error: string };
const clean = (e: { message: string; code?: string } | null, f: string) => (e && (e.code === "P0001" || (e.message.length < 200 && !/violates|function|relation|column/.test(e.message))) ? e.message : `${f} Try again; if it keeps failing, ask your office (see Who to contact).`);
const PATH = "/dashboard/tests";

export type CampusRow = { id: number; name: string; copy_id: number | null; published: boolean | null; started: number | null };
export type UniSummaryRow = { campus: string; test_id: number; is_source: boolean; published: boolean; students: number; started: number; submitted: number; average: number | null; average_percent: number | null; passed: number | null; total: number | null };
type SendResult = { campus: string; status: "sent" | "updated" | "started" | "no_year" | "no_subject" | "no_sections"; id?: number; no_areas?: boolean };

const SAY: Record<SendResult["status"], string> = {
  sent: "sent", updated: "updated", started: "already started there, so its questions stay as they were",
  no_year: "no current year is set there", no_subject: "no matching subject (same course code or name)", no_sections: "no class with the same name",
};

export async function sendToCampuses(testId: number, campuses: number[]): Promise<R> {
  if (!campuses.length) return { ok: false, error: "Choose the campuses." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("send_test_to_campuses" as never, { p_test: testId, p_campuses: campuses } as never);
  if (error) return { ok: false, error: clean(error, "Could not send the test.") };
  revalidatePath(PATH);
  const rows = (data ?? []) as unknown as SendResult[];
  const text = rows.map((r) => `${r.campus}: ${SAY[r.status] ?? r.status}${r.no_areas ? " (it has no exam areas yet)" : ""}`).join("; ");
  return rows.some((r) => r.status === "sent" || r.status === "updated") ? { ok: true, message: text } : { ok: false, error: text || "Nothing was sent." };
}

export async function setCampusTest(testId: number, opens: string, closes: string, location: string, zones: number[], publish: boolean): Promise<R> {
  const o = new Date(opens), c = new Date(closes);
  if (Number.isNaN(o.getTime()) || Number.isNaN(c.getTime())) return { ok: false, error: "Check the times." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_campus_test" as never, { p_test: testId, p_opens: o.toISOString(), p_closes: c.toISOString(), p_location: location, p_zones: zones, p_publish: publish } as never);
  if (error) return { ok: false, error: clean(error, "Could not save. Check what you entered and try again; if it keeps failing, ask your office (see Who to contact).") };
  revalidatePath(PATH);
  return { ok: true, message: publish ? "Saved and published: the campus's students can see it." : "Saved (not published yet)." };
}

export async function universitySummary(testId: number): Promise<UniSummaryRow[]> {
  const supabase = await createClient();
  const { data } = await supabase.rpc("university_test_summary" as never, { p_test: testId } as never);
  return (data ?? []) as unknown as UniSummaryRow[];
}
