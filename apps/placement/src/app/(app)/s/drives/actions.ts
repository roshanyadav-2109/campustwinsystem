"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import { RULE_LABEL } from "@/lib/eligibility";
import { str } from "@/lib/drive";
import type { ActionResult } from "@/components/action-form";

type Prev = ActionResult;

// The database decides: eligible, before the deadline, drive open, approved resume when the office asks for one.
export async function applyJob(_: Prev, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const [kind, rid] = str(f, "resume").split(":");
  const drive = Number(f.get("drive")) || null;
  const share = f.getAll("share").map(String).filter((x) => x === "profile_share" || x === "resume_share" || x === "contact_share");
  const { error } = await loose(db).rpc("apply", { p_job: Number(f.get("job")), p_resume_kind: kind === "built" || kind === "file" ? kind : null, p_resume_id: Number(rid) || null });
  if (error) {
    // "You are not eligible for this job (min_cgpa, branches)" -> plain words
    const m = /\(([a-z_, ]+)\)$/.exec(error.message);
    if (m && error.message.startsWith("You are not eligible")) return { error: `You are not eligible: ${m[1].split(", ").map((k) => RULE_LABEL[k] ?? k).join("; ")}.` };
    return { error: friendly(error.message) };
  }
  // consent per drive (package E's plc.consent_set): without it the recruiter sees nothing of this application
  if (drive && share.length) {
    const { error: ce } = await loose(db).rpc("consent_set", { p_org: org.id, p_drive: drive, p_scopes: share, p_granted: true });
    if (ce) {
      revalidatePath("/s", "layout");
      return { error: `Applied, but sharing with the company was not saved: ${friendly(ce.message)} Set it under Sharing and privacy.` };
    }
  }
  revalidatePath("/s", "layout");
  return { ok: share.length || !drive ? "Applied. You can follow it under My applications." : "Applied. The company sees your application only after you share it (Sharing and privacy)." };
}

export async function withdrawApp(_: Prev, f: FormData): Promise<ActionResult> {
  const { db } = await getCtx();
  const { error } = await loose(db).rpc("withdraw_application", { p_app: Number(f.get("id")), p_reason: str(f, "reason") || null });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/s", "layout");
  return { ok: "Application withdrawn." };
}
