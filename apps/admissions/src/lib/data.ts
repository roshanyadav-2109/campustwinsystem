import "server-only";
import { cache } from "react";
import type { Ctx } from "@/lib/context";
import { loose } from "@/lib/loose";
import type { Person, Programme, Source } from "@/lib/leads";

// Pick-lists read by several pages (row security decides what each person sees).
export const programmesOf = cache(async (ctx: Ctx): Promise<Programme[]> => {
  const { data } = await loose(ctx.db).from("programme")
    .select("id, code, name, level, campus, department, intake, app_fee, is_open, duration_years, eligibility, sort")
    .eq("org_id", ctx.org.id).order("sort").order("name");
  return (data ?? []) as Programme[];
});

// The key column is not readable by people (heads read keys through adm.source_keys).
export const sourcesOf = cache(async (ctx: Ctx): Promise<Source[]> => {
  const { data } = await loose(ctx.db).from("source")
    .select("id, kind, name, campaign, utm_source, utm_medium, utm_campaign, cost, starts_on, ends_on, is_active")
    .eq("org_id", ctx.org.id).order("is_active", { ascending: false }).order("name");
  return (data ?? []) as Source[];
});

export const peopleOf = cache(async (ctx: Ctx): Promise<Person[]> => {
  const { data } = await loose(ctx.db).rpc("staff_people", { p_org: ctx.org.id });
  return ((data ?? []) as Person[]).sort((a, b) => a.name.localeCompare(b.name));
});

/** People who can own enquiries (counsellors and heads). */
export async function counsellorsOf(ctx: Ctx): Promise<Person[]> {
  return (await peopleOf(ctx)).filter((p) => p.roles.includes("counsellor") || p.roles.includes("head"));
}
