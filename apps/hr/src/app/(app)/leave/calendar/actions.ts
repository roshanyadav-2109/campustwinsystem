"use server";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import type { ActionResult } from "@/components/action-form";

export type FeedResult = { error?: string; url?: string; label?: string } | null;

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

// Makes (or replaces) a calendar link. The link is returned once and never stored: the database keeps only its hash.
export async function createFeed(_: FeedResult, f: FormData): Promise<FeedResult> {
  const ctx = await getCtx();
  const kind = str(f, "kind");
  if (!["me", "team", "holidays"].includes(kind)) return { error: "Choose which calendar you want." };
  const cal = Number(str(f, "calendar"));
  const { data, error } = await loose(ctx.db).rpc("feed_create", {
    p_org: ctx.org.id, p_kind: kind, p_calendar: kind === "holidays" && Number.isInteger(cal) && cal > 0 ? cal : null, p_all: f.get("all") === "on",
  });
  if (error || !data?.token) return { error: friendly(error?.message ?? "Could not make the link.") };
  const host = ((await headers()).get("host") ?? "").split(":")[0];
  revalidatePath("/leave/calendar");
  return { url: `https://${host}/cal/${data.token}.ics`, label: kind === "me" ? "My leave, holidays and shifts" : kind === "team" ? "Team leave" : "Holidays" };
}

export async function revokeFeed(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const id = Number(str(f, "id"));
  if (!Number.isInteger(id)) return { error: "Link not found." };
  const { error } = await loose(ctx.db).rpc("feed_revoke", { p_feed: id });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/leave/calendar");
  return { ok: "Link revoked. Calendars that used it stop updating." };
}

export async function saveCalendarPrivacy(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const { error } = await loose(ctx.db).rpc("calendar_setting_set", { p_org: ctx.org.id, p_show: f.get("show") === "on" });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/leave/calendar");
  return { ok: "Saved." };
}
