"use server";
import { revalidatePath } from "next/cache";
import { getOpsCtx } from "@/lib/context";
import { SLUG_RE } from "@/lib/supabase";
import { rememberInstitution } from "@/lib/org";
import type { ActionResult } from "@/components/action-form";

// Another institution the person is staff of. The database honours it only where they are a member.
export async function switchInstitution(_: ActionResult, f: FormData): Promise<ActionResult> {
  const slug = String(f.get("org") ?? "").toLowerCase();
  const ctx = await getOpsCtx();
  if (!SLUG_RE.test(slug) || !ctx.institutions.some((i) => i.slug === slug)) return { error: "Choose one of your institutions." };
  await rememberInstitution(slug);
  revalidatePath("/", "layout");
  return { go: "/home" };
}

// University central admins work in one campus at a time, exactly as in CampusTwin (profile.active_campus_id;
// the database guards which campuses are allowed).
export async function switchCampus(_: ActionResult, f: FormData): Promise<ActionResult> {
  const campus = Number(f.get("campus"));
  const ctx = await getOpsCtx();
  if (!ctx.universityAdmin || !ctx.campuses.some((c) => c.id === campus)) return { error: "Choose one of your campuses." };
  const { error } = await ctx.db.from("profile").update({ active_campus_id: campus }).eq("id", ctx.userId);
  if (error) return { error: "The campus could not be switched. Please try again." };
  revalidatePath("/", "layout");
  return { go: "/home" };
}
