"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

export type MerittoSetup = {
  enabled: boolean; has_token: boolean; token_hint: string | null; header_name: string | null; has_header: boolean;
  events: string[]; confirmed_values: string[]; confirmed_events: string[]; auto_accept: boolean; mapping: Record<string, string>;
};
type R<T = object> = ({ ok: true } & T) | { ok: false; error: string };
const fail = (e: { code?: string; message: string }) => ({ ok: false as const, error: e.code === "P0001" ? e.message : "This could not be saved. Please try again." });
const PATH = "/dashboard/settings/meritto";

export async function getMerittoSetup(): Promise<MerittoSetup | null> {
  const supabase = await createClient();
  const { data } = await supabase.rpc("meritto_setup_get" as never);
  return (data as MerittoSetup | null) ?? null;
}

const list = (v: string) => v.split(/[\n,]/).map((x) => x.trim()).filter(Boolean).slice(0, 40);

export async function saveMerittoSetup(input: { enabled: boolean; events: string; values: string; confEvents: string; auto: boolean; mapping: Record<string, string> }): Promise<R> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("meritto_setup_save" as never, {
    p_enabled: !!input.enabled, p_events: list(input.events), p_values: list(input.values), p_conf_events: list(input.confEvents), p_auto: !!input.auto, p_mapping: input.mapping,
  } as never);
  if (error) return fail(error);
  revalidatePath(PATH);
  return { ok: true };
}

/** A new endpoint link (and secret header value when a header name is given). Shown once; the old link stops working. */
export async function rotateMeritto(headerName: string): Promise<R<{ token: string; headerName: string | null; headerValue: string | null }>> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("meritto_rotate" as never, { p_header_name: headerName.trim() || null } as never);
  if (error) return fail(error);
  const d = data as { token: string; header_name: string | null; header_value: string | null };
  revalidatePath(PATH);
  return { ok: true, token: d.token, headerName: d.header_name, headerValue: d.header_value };
}

export async function acceptMeritto(intakeId: number, classId: number | null, mergeInto: number | null): Promise<R> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("meritto_accept" as never, { p_intake: intakeId, p_class: classId, p_merge: mergeInto } as never);
  if (error) return fail(error);
  revalidatePath("/dashboard/admissions/meritto"); revalidatePath("/dashboard/admissions");
  return { ok: true };
}

export async function rejectMeritto(intakeId: number, reason: string): Promise<R> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("meritto_reject" as never, { p_intake: intakeId, p_reason: reason } as never);
  if (error) return fail(error);
  revalidatePath("/dashboard/admissions/meritto");
  return { ok: true };
}
