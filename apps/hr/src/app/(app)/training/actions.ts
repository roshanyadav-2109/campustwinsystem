"use server";
import { actor, done, intOrNull, isDay, numOrNull, str } from "@/lib/act";
import { friendly } from "@/lib/format";
import { deleteOrQueue, noteUpload } from "@/lib/r2-queue";
import { discardIssued, headObject, issuedTo, keyBelongsTo } from "@/lib/r2";
import { DOC_MAX_BYTES, DOC_TYPES } from "@/lib/people";
import { TRAINING_KINDS } from "@/lib/recruit";
import type { ActionResult } from "@/components/action-form";

// A training record. The certificate, if any, was already put in private storage by the browser
// (using the employee file upload link); this checks it arrived and belongs to this person.
export async function addTraining(input: {
  employeeId: number; title: string; kind: string; provider: string; from: string; to: string; hours: string; mode: string;
  certKey: string | null; certType: string | null;
}): Promise<ActionResult> {
  const { ldb, org, employeeId, isHr, userId } = await actor();
  const emp = isHr ? input.employeeId : employeeId;
  if (!emp) return { error: "Choose the person." };
  const title = input.title.trim();
  if (!title) return { error: "Give the programme a name." };
  if (!TRAINING_KINDS.some(([k]) => k === input.kind)) return { error: "Choose the kind of programme." };
  if (!isDay(input.from) || (input.to && !isDay(input.to))) return { error: "Check the dates." };
  if (input.to && input.to < input.from) return { error: "The end date is before the start date." };
  const hours = numOrNull(input.hours.trim());
  if (hours !== null && (hours < 0 || hours > 5000)) return { error: "Check the hours." };
  let size: number | null = null;
  if (input.certKey) {
    if (!keyBelongsTo(input.certKey, org.id, emp) || !(await issuedTo(input.certKey, userId))) return { error: "That file does not belong here." };
    const head = await headObject(input.certKey);
    if (!head || head.size <= 0 || head.size > DOC_MAX_BYTES || !DOC_TYPES.includes(input.certType ?? "")) {
      return { error: "The certificate did not arrive. Please try again." + (await discardIssued(input.certKey, userId)) };
    }
    size = head.size;
  }
  const { error } = await ldb.from("training").insert({
    org_id: org.id, employee_id: emp, title: title.slice(0, 200), kind: input.kind, provider: input.provider.trim().slice(0, 200) || null,
    from_date: input.from, to_date: input.to || null, hours, mode: input.mode === "online" ? "online" : "offline",
    certificate_key: input.certKey, certificate_type: input.certKey ? (input.certType ?? "").slice(0, 100) : null,
  });
  void size;
  if (error) {
    return { error: friendly(error.message) + (input.certKey ? await discardIssued(input.certKey, userId) : "") };
  }
  return done("Training recorded.");
}

export async function removeTraining(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { ldb, org } = await actor();
  const id = intOrNull(str(f, "id"));
  if (!id) return { error: "Not found." };
  const { data: t } = await ldb.from("training").select("certificate_key").eq("org_id", org.id).eq("id", id).maybeSingle();
  const { error, count } = await ldb.from("training").delete({ count: "exact" }).eq("org_id", org.id).eq("id", id);
  if (error) return { error: friendly(error.message) };
  if (!count) return { error: "You cannot remove this record." };
  if (t?.certificate_key) {
    const r = await deleteOrQueue(ldb, org.id, t.certificate_key);
    if (!r) return { ok: "Removed. The stored certificate will be cleared automatically shortly." };
  }
  return done("Removed.");
}

export async function verifyTraining(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { ldb } = await actor();
  const id = intOrNull(str(f, "id"));
  if (!id) return { error: "Not found." };
  const on = str(f, "on") === "1";
  const { error } = await ldb.rpc("verify_training", { p_id: id, p_on: on });
  return error ? { error: friendly(error.message) } : done(on ? "Verified." : "Verification removed.");
}
