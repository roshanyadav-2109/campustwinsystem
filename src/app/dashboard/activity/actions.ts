"use server";
import { createClient } from "@/lib/supabase/server";
import { ACTIVITY_PAGE, type ActivityRow } from "@/lib/activity-words";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// One page of someone's activity, older than the last row shown. The database decides whose history the person may read
// (public.activity_of, 1063); a person they may not see comes back as an empty page.
export async function moreActivity(person: string | null, beforeAt: string, beforeId: number): Promise<ActivityRow[]> {
  if ((person && !UUID.test(person)) || Number.isNaN(Date.parse(beforeAt)) || !Number.isSafeInteger(beforeId)) return [];
  const { data } = await (await createClient()).rpc("activity_of" as never, { p_person: person, p_before: beforeAt, p_before_id: beforeId, p_limit: ACTIVITY_PAGE } as never);
  return (data ?? []) as unknown as ActivityRow[];
}
