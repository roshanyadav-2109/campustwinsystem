"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import { dataFromForm } from "@/lib/resume";
import { checkUpload, discardIssued } from "@/lib/r2";
import { deleteOrQueue } from "@/lib/r2-queue";
import type { ActionResult } from "@/components/action-form";

type Prev = ActionResult;

async function me() {
  const ctx = await getCtx();
  if (!ctx.studentId) throw new Error("Your student record is not linked to this login.");
  return ctx as typeof ctx & { studentId: number };
}

export async function newResume(_: Prev, f: FormData): Promise<ActionResult> {
  const { db, org } = await me();
  const { data, error } = await loose(db).rpc("save_resume", {
    p_org: org.id, p_id: null, p_title: String(f.get("title") ?? "My resume").slice(0, 80), p_template: String(f.get("template") ?? "classic"), p_data: {}, p_show_photo: false,
  });
  if (error) return { error: friendly(error.message) };
  return { ok: "Resume created.", go: `/s/resume/${data}` };
}

export async function saveResume(_: Prev, f: FormData): Promise<ActionResult> {
  const { db, org } = await me();
  const id = Number(f.get("id"));
  const { error } = await loose(db).rpc("save_resume", {
    p_org: org.id, p_id: id, p_title: String(f.get("title") ?? "").slice(0, 80), p_template: String(f.get("template") ?? "classic"),
    p_data: dataFromForm(f), p_show_photo: f.get("show_photo") === "on",
  });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/s/resume", "layout");
  return { ok: "Resume saved." };
}

export async function submitResume(_: Prev, f: FormData): Promise<ActionResult> {
  const { db, org } = await me();
  const { error } = await loose(db).rpc("submit_resume", { p_org: org.id, p_id: Number(f.get("id")) });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/s/resume", "layout");
  return { ok: "Sent to the placement office." };
}

export async function deleteResume(_: Prev, f: FormData): Promise<ActionResult> {
  const { db, org } = await me();
  const kind = String(f.get("kind"));
  const id = Number(f.get("id"));
  if (kind === "file") {
    const { data, error } = await loose(db).rpc("delete_resume_file", { p_org: org.id, p_id: id });
    if (error) return { error: friendly(error.message) };
    await deleteOrQueue(db, org.id, data as string | null);
  } else {
    const { error } = await loose(db).rpc("delete_resume", { p_org: org.id, p_id: id });
    if (error) return { error: friendly(error.message) };
  }
  revalidatePath("/s/resume", "layout");
  return { ok: "Resume removed.", go: "/s/resume" };
}

export async function makeDefault(_: Prev, f: FormData): Promise<ActionResult> {
  const { db, org } = await me();
  const { error } = await loose(db).rpc("set_default_resume", { p_org: org.id, p_kind: String(f.get("kind")), p_id: Number(f.get("id")) });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/s/resume", "layout");
  return { ok: "Default resume set." };
}

export async function saveResumeFile(key: string, _mime: string, _size: number, extra: Record<string, string>): Promise<ActionResult> {
  const { db, org, studentId, userId } = await me();
  const chk = await checkUpload(key, "resume", org.id, studentId, userId, ["application/pdf"], 2 * 1024 * 1024);
  if (!chk.ok) return { error: chk.error };
  const { error } = await loose(db).rpc("add_resume_file", { p_org: org.id, p_title: (extra.title || "Resume").slice(0, 80), p_key: key, p_bytes: chk.size });
  if (error) return { error: friendly(error.message) + (await discardIssued(key, userId)) };
  revalidatePath("/s/resume", "layout");
  return { ok: "Resume uploaded." };
}
