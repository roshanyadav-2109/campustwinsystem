/* eslint-disable @typescript-eslint/no-explicit-any */
import "server-only";
import { requireArea, type OpsCtx } from "@/lib/context";
import { loose, type Loose } from "@/lib/loose";

// Mess pages (package B). The 0316 functions check the person's mess units themselves; these values only shape screens.

export type MessRow = { unit_id: number; name: string; hostel_id: number | null; hostel_name: string | null; billing: string; capacity: number | null;
  members: number; my_level: "head" | "staff" | "viewer"; has_settings: boolean };
export type MessScope = { ctx: OpsCtx; ldb: Loose; messes: MessRow[]; mess: MessRow | null; canAct: boolean; isHead: boolean; qs: string };

export async function messScope(sp: { m?: string }): Promise<MessScope> {
  const ctx = await requireArea("mess");
  const ldb = loose(ctx.db);
  const { data } = await ldb.rpc("ops_mess_list");
  const messes = ((data ?? []) as any[]).map((r) => ({ ...r, unit_id: Number(r.unit_id) })) as MessRow[];
  const mess = messes.find((m) => String(m.unit_id) === sp.m) ?? messes[0] ?? null;
  const canAct = !!mess && !ctx.readOnly && mess.my_level !== "viewer";
  return { ctx, ldb, messes, mess, canAct, isHead: canAct && mess!.my_level === "head", qs: mess ? `?m=${mess.unit_id}` : "" };
}

export const MEALS = [["breakfast", "Breakfast", 1], ["lunch", "Lunch", 2], ["snacks", "Snacks", 4], ["dinner", "Dinner", 8]] as const;
export type Meal = (typeof MEALS)[number][0];
export const MEAL_LABEL: Record<string, string> = Object.fromEntries(MEALS.map(([k, l]) => [k, l]));
export const DIETS = [["veg", "Vegetarian"], ["non_veg", "Non-vegetarian"], ["eggetarian", "Eggetarian"], ["jain", "Jain"], ["vegan", "Vegan"]] as const;
export const DIET_LABEL: Record<string, string> = Object.fromEntries(DIETS);
export const AVOID = [["egg", "Egg"], ["dairy", "Dairy"], ["nuts", "Nuts"], ["gluten", "Gluten"], ["onion_garlic", "Onion and garlic"], ["seafood", "Seafood"], ["mushroom", "Mushroom"]] as const;
export const AVOID_LABEL: Record<string, string> = Object.fromEntries(AVOID);
export const SERVICE_LABEL: Record<string, string> = { room_delivery: "Room delivery", light_diet: "Light diet", both: "Light diet to the room" };

/** Meals bitmask as words: 15 -> "All meals", 10 -> "Lunch, Dinner". */
export function mealsText(mask: number): string {
  if ((mask & 15) === 15) return "All meals";
  return MEALS.filter(([, , b]) => mask & b).map(([, l]) => l).join(", ") || "No meals";
}
/** The meal being served now (India time), for the counter. */
export function mealNow(): Meal {
  const h = Number(new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hour12: false, timeZone: "Asia/Kolkata" }).format(new Date()));
  return h < 11 ? "breakfast" : h < 16 ? "lunch" : h < 19 ? "snacks" : "dinner";
}
export const rupees = (n: number | string | null | undefined) =>
  `Rs ${Number(n ?? 0).toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
/** Monday of the week a day falls in (YYYY-MM-DD). */
export function weekStart(day: string): string {
  const d = new Date(day + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}
export const monthStart = (day: string) => day.slice(0, 7) + "-01";
export function prevMonth(month: string): string {
  const d = new Date(month + "T00:00:00Z"); d.setUTCMonth(d.getUTCMonth() - 1); return d.toISOString().slice(0, 10);
}
export function nextMonth(month: string): string {
  const d = new Date(month + "T00:00:00Z"); d.setUTCMonth(d.getUTCMonth() + 1); return d.toISOString().slice(0, 10);
}
export const monthLabel = (month: string) => new Date(month + "T00:00:00Z").toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });
