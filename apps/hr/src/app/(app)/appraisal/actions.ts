"use server";
import { revalidatePath } from "next/cache";
import { actor, done, intOrNull, isDay, numOrNull, str } from "@/lib/act";
import { friendly } from "@/lib/format";
import { CYCLE_STAGES, DEFAULT_RATING_LABELS } from "@/lib/recruit";
import type { ActionResult } from "@/components/action-form";

function cycleFields(f: FormData) {
  const scale = intOrNull(str(f, "scale_max")) ?? 5;
  const labels = str(f, "rating_labels").split("\n").map((x) => x.trim()).filter(Boolean).slice(0, 10);
  return {
    name: str(f, "name"), period_start: str(f, "period_start"), period_end: str(f, "period_end"), scale_max: scale,
    rating_labels: labels.length ? labels : scale === 5 ? DEFAULT_RATING_LABELS : null,
    use_reviewer: f.get("use_reviewer") === "on", form_id: intOrNull(str(f, "form_id")), calibrate: f.get("calibrate") === "on", staff_category: str(f, "staff_category") || null,
  };
}

export async function saveCycle(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { ldb, org, isHr } = await actor();
  if (!isHr) return { error: "Only HR can set up an appraisal cycle." };
  const c = cycleFields(f);
  if (!c.name) return { error: "Give the cycle a name." };
  if (!isDay(c.period_start) || !isDay(c.period_end) || c.period_end < c.period_start) return { error: "Check the period dates." };
  if (c.scale_max < 3 || c.scale_max > 10) return { error: "The rating scale can be 3 to 10." };
  if (c.rating_labels && c.rating_labels.length !== c.scale_max) return { error: `Give ${c.scale_max} rating labels, one per line, or leave it empty.` };
  const id = intOrNull(str(f, "id"));
  if (id) {
    const { error } = await ldb.from("review_cycle").update(c).eq("org_id", org.id).eq("id", id);
    return error ? { error: friendly(error.message) } : done("Saved.");
  }
  const { data, error } = await ldb.from("review_cycle").insert({ org_id: org.id, ...c }).select("id").single();
  if (error) return { error: error.message.includes("duplicate") ? "A cycle with this name already exists." : friendly(error.message) };
  revalidatePath("/", "layout");
  return { go: `/appraisal/${data.id}` };
}

export async function startReviews(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { ldb } = await actor();
  const id = intOrNull(str(f, "id"));
  if (!id) return { error: "Not found." };
  const { data, error } = await ldb.rpc("start_cycle_reviews", { p_cycle: id });
  return error ? { error: friendly(error.message) } : done(data ? `${data} people added to the cycle.` : "Everyone is already in the cycle.");
}

export async function setCycleStage(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { ldb } = await actor();
  const id = intOrNull(str(f, "id"));
  const stage = str(f, "stage");
  if (!id || !CYCLE_STAGES.some(([k]) => k === stage)) return { error: "Not found." };
  const { error } = await ldb.rpc("set_cycle_stage", { p_cycle: id, p_stage: stage });
  return error ? { error: friendly(error.message) } : done("The cycle has moved on.");
}

export async function setReviewers(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { ldb } = await actor();
  const id = intOrNull(str(f, "review_id"));
  if (!id) return { error: "Not found." };
  const { error } = await ldb.rpc("set_reviewers", { p_review: id, p_reviewer: intOrNull(str(f, "reviewer_id")), p_reviewer2: intOrNull(str(f, "reviewer2_id")) });
  return error ? { error: friendly(error.message) } : done("Reviewers saved.");
}

export async function saveGoal(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { ldb } = await actor();
  const cycle = intOrNull(str(f, "cycle_id"));
  const emp = intOrNull(str(f, "employee_id"));
  const title = str(f, "title");
  const weight = numOrNull(str(f, "weight"));
  if (!cycle || !emp) return { error: "Not found." };
  if (!title) return { error: "Describe the goal." };
  if (weight === null) return { error: "Give the weight, 0 to 100." };
  const { error } = await ldb.rpc("save_goal", {
    p_cycle: cycle, p_employee: emp, p_id: intOrNull(str(f, "id")), p_title: title, p_detail: str(f, "detail") || null, p_target: str(f, "target") || null, p_weight: weight,
  });
  return error ? { error: friendly(error.message) } : done("Goal saved.");
}

export async function deleteGoal(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { ldb } = await actor();
  const id = intOrNull(str(f, "id"));
  if (!id) return { error: "Not found." };
  const { error } = await ldb.rpc("delete_goal", { p_id: id });
  return error ? { error: friendly(error.message) } : done("Goal removed.");
}

// Scores arrive as score_<goal id> and comment_<goal id>.
function goalScores(f: FormData) {
  const out: Record<string, { score: number | null; comment: string }> = {};
  for (const [k] of f.entries()) {
    const m = /^score_(\d+)$/.exec(k);
    if (m) out[m[1]] = { score: numOrNull(str(f, k)), comment: str(f, `comment_${m[1]}`) };
  }
  return out;
}

export async function saveSelfReview(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { ldb } = await actor();
  const cycle = intOrNull(str(f, "cycle_id"));
  if (!cycle) return { error: "Not found." };
  const submit = str(f, "intent") === "submit";
  const rating = numOrNull(str(f, "rating"));
  if (submit && rating === null) return { error: "Give your overall rating before submitting." };
  const { error } = await ldb.rpc("save_self_review", { p_cycle: cycle, p_scores: goalScores(f), p_rating: rating, p_comment: str(f, "comment") || null, p_submit: submit });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/", "layout");
  return submit ? { go: `/appraisal/${cycle}/me`, ok: "Your self review is submitted." } : done("Draft saved.");
}

export async function saveManagerReview(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { ldb } = await actor();
  const review = intOrNull(str(f, "review_id"));
  const rating = numOrNull(str(f, "rating"));
  if (!review) return { error: "Not found." };
  if (rating === null) return { error: "Give the overall rating." };
  const { error } = await ldb.rpc("save_manager_review", {
    p_review: review, p_scores: goalScores(f), p_rating: rating, p_comment: str(f, "comment") || null, p_second: str(f, "second") === "1",
  });
  return error ? { error: friendly(error.message) } : done("Review saved.");
}

export async function calibrateReview(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { ldb } = await actor();
  const review = intOrNull(str(f, "review_id"));
  if (!review) return { error: "Not found." };
  const { error } = await ldb.rpc("calibrate", { p_review: review, p_final: numOrNull(str(f, "final")), p_final_comment: str(f, "final_comment") || null, p_note: str(f, "note") || null });
  return error ? { error: friendly(error.message) } : done("Final rating saved.");
}

export async function issueAppraisalLetters(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { ldb } = await actor();
  const cycle = intOrNull(str(f, "cycle_id"));
  const tpl = intOrNull(str(f, "template_id"));
  if (!cycle || !tpl) return { error: "Choose a letter." };
  const { data, error } = await ldb.rpc("issue_appraisal_letters", { p_cycle: cycle, p_template: tpl });
  return error ? { error: friendly(error.message) } : done(data ? `${data} letters made${data >= 150 ? ". Run it again for the rest." : "."}` : "There are no more letters to make.");
}

export async function saveForm(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { ldb, org, isHr } = await actor();
  if (!isHr) return { error: "Only HR can set up an appraisal form." };
  const titles = f.getAll("item_title").map((x) => String(x).trim());
  const details = f.getAll("item_detail").map((x) => String(x).trim());
  const weights = f.getAll("item_weight").map((x) => String(x).trim());
  const items: { title: string; detail: string; weight: number }[] = [];
  for (let i = 0; i < titles.length; i++) {
    if (!titles[i] && !weights[i]) continue;
    const weight = numOrNull(weights[i]);
    if (!titles[i] || weight === null) return { error: `Item ${i + 1} needs both a title and a weight.` };
    items.push({ title: titles[i], detail: details[i] ?? "", weight });
  }
  if (!items.length) return { error: "Add at least one item." };
  const { error } = await ldb.rpc("save_appraisal_form", { p_org: org.id, p_id: intOrNull(str(f, "id")), p_name: str(f, "name"), p_items: items });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/", "layout");
  return { go: "/appraisal/forms" };
}
