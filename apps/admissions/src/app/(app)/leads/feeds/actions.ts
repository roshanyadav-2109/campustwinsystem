"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import type { ActionResult } from "@/components/action-form";

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const intake = (f: FormData) => { const v = str(f, "intake"); return /^\d{1,18}$/.test(v) ? Number(v) : null; };

async function decide(f: FormData, action: "accept" | "merge" | "reject", p: Record<string, unknown>): Promise<ActionResult> {
  const ctx = await getCtx();
  const id = intake(f);
  if (!id) return { error: "Entry not found." };
  const { error } = await loose(ctx.db).rpc("feed_decide", { p_org: ctx.org.id, p_intake: id, p_action: action, p });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/", "layout");
  return { ok: action === "accept" ? "Added as an enquiry." : action === "merge" ? "Merged into the enquiry." : "Rejected." };
}

// Accept as a new enquiry, with the details fixed where they were wrong.
export async function acceptFeed(_: ActionResult, f: FormData): Promise<ActionResult> {
  return decide(f, "accept", { full_name: str(f, "full_name"), phone: str(f, "phone"), email: str(f, "email"), programme_code: str(f, "programme_code") });
}

// Merge into an enquiry that already exists: the one found as a duplicate, or one whose number is typed.
export async function mergeFeed(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  let lead = str(f, "lead_id");
  const no = str(f, "lead_no");
  if (no) {
    const { data } = await loose(ctx.db).from("lead").select("id").eq("org_id", ctx.org.id).ilike("lead_no", no.replace(/[%,()*\\]/g, "")).limit(1).maybeSingle();
    if (!data) return { error: "No enquiry has that number." };
    lead = String((data as { id: number }).id);
  }
  if (!/^\d{1,18}$/.test(lead)) return { error: "Choose the enquiry to merge into." };
  return decide(f, "merge", { lead_id: lead });
}

export async function rejectFeed(_: ActionResult, f: FormData): Promise<ActionResult> {
  const reason = str(f, "reason");
  if (reason.length < 3) return { error: "Say why." };
  return decide(f, "reject", { reason: reason.slice(0, 300) });
}
