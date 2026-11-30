"use server";
import { actor, done, intOrNull } from "@/lib/act";
import { friendly } from "@/lib/format";
import { questionsPayload, type DraftQuestion } from "@/lib/apply-form";
import type { ActionResult } from "@/components/action-form";

// HR designs the application form of an opening. The database checks everything again (who may, how many questions, the rules).
export async function saveForm(input: { opening: number; builtin: Record<string, string>; intro: string; questions: DraftQuestion[] }): Promise<ActionResult> {
  const { ldb, isHr } = await actor();
  if (!isHr) return { error: "Only HR can design application forms." };
  const opening = intOrNull(String(input.opening));
  if (!opening) return { error: "Opening not found." };
  const { error } = await ldb.rpc("save_form", { p_opening: opening, p_builtin: input.builtin, p_intro: input.intro.trim() || null, p_questions: questionsPayload(input.questions) });
  return error ? { error: friendly(error.message) } : done("Form saved.");
}

export async function publishForm(opening: number, publish: boolean): Promise<ActionResult> {
  const { ldb, isHr } = await actor();
  if (!isHr) return { error: "Only HR can design application forms." };
  const { error } = await ldb.rpc("publish_form", { p_opening: opening, p_publish: publish });
  return error ? { error: friendly(error.message) } : done(publish ? "The form is live. Candidates now see it." : "The form is a draft again. Candidates see the standard form.");
}
