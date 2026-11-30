import { NextResponse, type NextRequest } from "next/server";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { csvLine } from "@/lib/csv";
import { STAGE_LABEL } from "@/lib/recruit";

// All answers of one opening as a spreadsheet, for HR. Row security decides what is readable; the export is written to the access log.
export async function GET(_: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^\d+$/.test(id)) return new NextResponse("Not found", { status: 404 });
  const { db: sdb, org } = await getCtx();
  const db = loose(sdb);
  const { data: hr } = await db.rpc("can_edit_records", { p_org: org.id });
  if (hr !== true) return new NextResponse("Not allowed", { status: 403 });
  const opening = Number(id);
  const [{ data: op }, { data: qs }, { data: apps }] = await Promise.all([
    db.from("opening").select("title").eq("org_id", org.id).eq("id", opening).maybeSingle(),
    db.from("apply_question").select("id, label").eq("org_id", org.id).eq("opening_id", opening).order("position").order("id"),
    db.from("application").select("id, applicant_id, stage, created_at, source_tag, screen_flag").eq("org_id", org.id).eq("opening_id", opening).order("created_at").limit(5000),
  ]);
  if (!op) return new NextResponse("Not found", { status: 404 });
  const appRows = (apps ?? []) as { id: number; applicant_id: number; stage: string; created_at: string; source_tag: string | null; screen_flag: string | null }[];
  const questions = (qs ?? []) as { id: number; label: string }[];
  const ids = appRows.map((a) => a.id);
  const apIds = [...new Set(appRows.map((a) => a.applicant_id))];
  const [{ data: people }, { data: answers }] = await Promise.all([
    apIds.length ? db.from("applicant").select("id, full_name, email, phone").in("id", apIds) : Promise.resolve({ data: [] }),
    ids.length ? db.from("application_answer").select("application_id, question_id, answer, file_key").in("application_id", ids).limit(100000) : Promise.resolve({ data: [] }),
  ]);
  const who = new Map(((people ?? []) as { id: number; full_name: string; email: string; phone: string | null }[]).map((p) => [p.id, p]));
  const byApp = new Map<number, Map<number, string>>();
  for (const w of (answers ?? []) as { application_id: number; question_id: number | null; answer: string | null; file_key: string | null }[]) {
    if (w.question_id == null) continue;
    const m = byApp.get(w.application_id) ?? new Map<number, string>();
    m.set(w.question_id, w.file_key ? "File uploaded" : (w.answer ?? ""));
    byApp.set(w.application_id, m);
  }
  const lines = [csvLine(["Candidate", "Email", "Phone", "Applied on", "Stage", "Source", "Flagged", ...questions.map((q) => q.label)])];
  for (const a of appRows) {
    const p = who.get(a.applicant_id);
    lines.push(csvLine([p?.full_name ?? "", p?.email ?? "", p?.phone ?? "", a.created_at.slice(0, 10), STAGE_LABEL[a.stage] ?? a.stage, a.source_tag ?? "", a.screen_flag ?? "",
      ...questions.map((q) => byApp.get(a.id)?.get(q.id) ?? "")]));
  }
  await db.rpc("log_export", { p_org: org.id, p_entity: "application_answers", p_rows: appRows.length });
  return new NextResponse("﻿" + lines.join("\r\n") + "\r\n", {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="answers-opening-${opening}.csv"`, "Cache-Control": "private, no-store" },
  });
}
