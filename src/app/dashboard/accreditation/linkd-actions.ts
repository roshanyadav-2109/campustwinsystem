"use server";
import { createClient } from "@/lib/supabase/server";

// LINK-D (0592, link alumni_campustwin_surveys): send an OBE alumni survey through Eternity Alumni. The database checks
// the person (the survey's owner), the link and the survey; sending twice sends once.
export type AlumniLink = { on: boolean; sent: Record<string, { at: string; answers: number }>; pending: number[] } | null;

export async function alumniLinkState(): Promise<AlumniLink> {
  const { data } = await (await createClient()).rpc("obe_alumni_link" as never);
  return (data ?? null) as AlumniLink;
}

export async function sendToAlumni(id: number, batch: number | null): Promise<{ ok: true; message: string } | { ok: false; error: string }> {
  const { data, error } = await (await createClient()).rpc("obe_send_to_alumni" as never, { p_survey: id, p_batch: batch } as never);
  if (error) return { ok: false, error: "Something went wrong. Please try again." };
  if (data) return { ok: false, error: String(data) };
  return { ok: true, message: "Sent. Eternity Alumni opens it for your alumni within a minute; their answers arrive here." };
}
