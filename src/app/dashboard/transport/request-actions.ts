"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

// A college student, or a parent in a school, asks for a bus route and stop (1127). The database checks who may ask.
type R = { ok: true; message?: string } | { ok: false; error: string };
const clean = (e: { message: string; code?: string }, f: string) => (e.code === "P0001" ? e.message : `${f} Try again; if it keeps failing, ask your office.`);
const isId = (n: number) => Number.isInteger(n) && n > 0;

export async function askForBus(studentId: number, routeId: number, pickup: number, drop: number): Promise<R> {
  if (![studentId, routeId, pickup, drop].every(isId)) return { ok: false, error: "Choose the route and the stops." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("transport_request_send" as never, { p_student: studentId, p_route: routeId, p_pickup: pickup, p_drop: drop } as never);
  if (error) return { ok: false, error: clean(error, "Could not send the request.") };
  revalidatePath("/dashboard/transport");
  return { ok: true, message: "Sent to the transport office." };
}

export async function cancelBusRequest(id: number): Promise<R> {
  if (!isId(id)) return { ok: false, error: "Not found." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("transport_request_cancel" as never, { p_id: id } as never);
  if (error) return { ok: false, error: clean(error, "Could not cancel.") };
  revalidatePath("/dashboard/transport");
  return { ok: true, message: "Request cancelled." };
}
