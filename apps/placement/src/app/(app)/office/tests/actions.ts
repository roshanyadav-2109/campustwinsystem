"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import { str, istInput } from "@/lib/drive";
import { audienceFrom } from "@/lib/tests";
import type { ActionResult } from "@/components/action-form";

type Prev = ActionResult;
const num = (f: FormData, k: string) => { const n = Number(f.get(k)); return Number.isInteger(n) && n > 0 ? n : null; };
const done = (ok: string): ActionResult => { revalidatePath("/office/tests", "layout"); return { ok }; };

export async function saveTest(_: Prev, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const id = num(f, "id");
  const p = { title: str(f, "title"), kind: str(f, "kind"), description: str(f, "description"), training_id: str(f, "training_id"),
    duration_min: str(f, "duration_min"), negative_marking: str(f, "negative_marking"), pass_mark: str(f, "pass_mark"),
    opens_at: istInput(f.get("opens_at")) ?? "", closes_at: istInput(f.get("closes_at")) ?? "", max_attempts: str(f, "max_attempts"),
    shuffle: f.get("shuffle") === "1", leaderboard: f.get("leaderboard") === "1", show_key_after_close: f.get("show_key") === "1", audience: audienceFrom(f) };
  if (!p.title) return { error: "Give the test a title." };
  const { data, error } = await loose(db).rpc("test_save", { p_org: org.id, p_id: id, p });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/office/tests", "layout");
  return id ? { ok: "Saved." } : { ok: "Test added. Now choose its questions.", go: `/office/tests/${data}` };
}

export async function setQuestions(_: Prev, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const qs = f.getAll("q").map(Number).filter((n) => Number.isInteger(n) && n > 0);
  const { data, error } = await loose(db).rpc("test_set_questions", { p_org: org.id, p_test: num(f, "test"), p_questions: qs });
  return error ? { error: friendly(error.message) } : done(`${data} questions in the test.`);
}

export async function pickRandom(_: Prev, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const { data, error } = await loose(db).rpc("test_pick_random", { p_org: org.id, p_test: num(f, "test"), p_topic: str(f, "topic") || null, p_n: num(f, "n") ?? 10,
    p_difficulty: str(f, "difficulty") || null });
  return error ? { error: friendly(error.message) } : done(`${data} questions added.`);
}

export async function setTestStatus(_: Prev, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const s = str(f, "status");
  const { error } = await loose(db).rpc("test_set_status", { p_org: org.id, p_test: num(f, "test"), p_status: s });
  return error ? { error: friendly(error.message) } : done(s === "published" ? "The test is open to students." : s === "closed" ? "The test is closed." : "Back to draft.");
}

function questionFrom(f: FormData) {
  const kind = str(f, "kind") || "single";
  const options = [1, 2, 3, 4, 5, 6].map((i) => str(f, `opt${i}`)).filter(Boolean);
  let answer: unknown;
  if (kind === "numeric") answer = { value: Number(str(f, "value")), tolerance: Number(str(f, "tolerance")) || 0 };
  else if (kind === "true_false") answer = [str(f, "tf") === "false" ? 1 : 0];
  else answer = f.getAll("right").map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n < options.length);
  return { topic: str(f, "topic"), kind, body: str(f, "body"), options, answer, explanation: str(f, "explanation"), marks: str(f, "marks") || "1",
    difficulty: str(f, "difficulty") || "medium", active: f.has("id") ? f.get("active") === "1" : true };
}

export async function saveQuestion(_: Prev, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const q = questionFrom(f);
  if (q.kind !== "numeric" && q.kind !== "true_false" && !(q.answer as number[]).length) return { error: "Tick the right option." };
  const { error } = await loose(db).rpc("qb_save", { p_org: org.id, p_id: num(f, "id"), p: q });
  return error ? { error: friendly(error.message) } : done(num(f, "id") ? "Question saved." : "Question added.");
}

// CSV columns: topic, kind (single|multi|numeric|true_false), question, option1..option6, answer (option numbers 1-6 separated by ;
// or the number for numeric, or true/false), marks, difficulty, explanation
export async function importQuestions(_: Prev, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const file = f.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "Choose a CSV file." };
  if (file.size > 1024 * 1024) return { error: "The file is larger than 1 MB." };
  const lines = parseCsv(await file.text());
  if (lines.length < 2) return { error: "The file has no rows under the header." };
  const head = lines[0].map((h) => h.trim().toLowerCase());
  const col = (r: string[], n: string) => { const i = head.indexOf(n); return i >= 0 ? (r[i] ?? "").trim() : ""; };
  const rows = lines.slice(1, 501).filter((r) => r.some((x) => x.trim())).map((r) => {
    const kind = col(r, "kind").toLowerCase() || "single";
    const options = [1, 2, 3, 4, 5, 6].map((i) => col(r, `option${i}`)).filter(Boolean);
    const a = col(r, "answer");
    const answer = kind === "numeric" ? { value: Number(a), tolerance: Number(col(r, "tolerance")) || 0 }
      : kind === "true_false" ? [/^f/i.test(a) ? 1 : 0]
      : a.split(/[;|]/).map((x) => Number(x.trim()) - 1).filter((n) => Number.isInteger(n) && n >= 0);
    return { topic: col(r, "topic"), kind, body: col(r, "question"), options, answer, marks: col(r, "marks"), difficulty: col(r, "difficulty").toLowerCase(), explanation: col(r, "explanation") };
  });
  const { data, error } = await loose(db).rpc("qb_import", { p_org: org.id, p_rows: rows });
  if (error) return { error: friendly(error.message) };
  const d = data as { added: number; rejected: { row: number; reason: string }[] };
  revalidatePath("/office/tests", "layout");
  return d.rejected.length ? { error: `${d.added} added. Not added: ${d.rejected.slice(0, 8).map((x) => `row ${x.row + 1} (${x.reason})`).join("; ")}${d.rejected.length > 8 ? "…" : ""}` } : { ok: `${d.added} questions added.` };
}

function parseCsv(text: string): string[][] {
  const out: string[][] = []; let row: string[] = []; let cur = ""; let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; continue; }
    if (ch === '"') q = true;
    else if (ch === ",") { row.push(cur); cur = ""; }
    else if (ch === "\n" || ch === "\r") { if (ch === "\r" && text[i + 1] === "\n") i++; row.push(cur); out.push(row); row = []; cur = ""; }
    else cur += ch;
  }
  if (cur || row.length) { row.push(cur); out.push(row); }
  return out;
}
