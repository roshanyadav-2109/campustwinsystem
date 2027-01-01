"use server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getSession } from "@/lib/session";
import { callOn, readFile } from "@/lib/voice";
import { cutLecture, cutNotes, withSounds } from "@/lib/tutor";

// Study material for the voice call's tutor (1176). The database decides who teaches the class; reading runs on our own voice server.
export type Source = { id: number; title: string; kind: "file" | "notes" | "lecture"; state: "waiting" | "ready" | "failed"; note: string | null; pages: number | null; /** pages or pictures still to be looked at */ left: number; lesson: boolean; on: string };
type R<T = object> = ({ ok: true } & T) | { ok: false; error: string };
const said = (e: { message: string; code?: string } | null, f: string) => (e?.code === "P0001" ? e.message : f);
const TYPES: Record<string, string> = { "application/pdf": "pdf", "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx", "application/vnd.openxmlformats-officedocument.presentationml.presentation": "pptx", "image/jpeg": "jpg", "image/png": "png" };
const WHY: Record<string, string> = { locked: "The file has a password", empty: "There are no words in it", big: "The file is too big inside", slow: "It took too long to read" };
async function open() { const s = await getSession(); return s && (await callOn(s)) ? await createClient() : null; }
const OFF = { ok: false as const, error: "Voice calls aren't on here" };

export async function studyList(sectionId: number, subjectId: number): Promise<R<{ list: Source[] }>> {
  const db = await open(); if (!db) return OFF;
  const { data, error } = await db.rpc("tutor_list" as never, { p_section: sectionId, p_subject: subjectId } as never);
  return error || !data ? { ok: false, error: "Couldn't open the study material." } : { ok: true, list: data as unknown as Source[] };
}
export async function signStudyFile(subjectId: number, type: string, size: number): Promise<R<{ key: string; url: string }>> {
  const db = await open(); if (!db) return OFF;
  const ext = TYPES[type]; if (!ext) return { ok: false, error: "Choose a PDF, Word, PowerPoint, JPG or PNG file." };
  if (!(size > 0) || size > 25 * 1024 * 1024) return { ok: false, error: "The file is over 25 MB." };
  const s = await getSession(), { data: may } = await db.from("teacher_allotment").select("id").eq("staff_id", s?.staffId ?? 0).eq("subject_id", subjectId).limit(1);
  if (!s || !may?.length) return { ok: false, error: "Only the teacher of this subject can add study material." };
  const { presignPrivatePut, tenantPrefixForSchool } = await import("@/lib/r2"), key = `${await tenantPrefixForSchool(s.schoolId)}/tutor/${subjectId}/${crypto.randomUUID()}.${ext}`;
  return { ok: true, key, url: await presignPrivatePut(key, 300, { maxBytes: 25 * 1024 * 1024 }) };
}
export async function addStudy(p: { sections: number[]; subjectId: number; kind: "file" | "notes" | "lecture"; title: string; key?: string; link?: string; text?: string }): Promise<R<{ id: number }>> {
  const db = await open(); if (!db) return OFF;
  const text = (p.text ?? "").slice(0, 900_000), link = (p.link ?? "").trim();
  if (p.kind !== "file" && text.trim().length < 40) return { ok: false, error: p.kind === "lecture" ? "Paste what was said in the lecture." : "Paste the notes." };
  if (link && !/^https:\/\/\S{4,}$/.test(link)) return { ok: false, error: "The link starts with https://" };
  const { data, error } = await db.rpc("tutor_add" as never, { p_sections: p.sections, p_subject: p.subjectId, p_kind: p.kind, p_title: p.title, p_key: p.key ?? null, p_link: link || null } as never);
  if (error || !data) return { ok: false, error: said(error, "Couldn't add it. Try again.") };
  const id = Number(data);
  if (p.kind !== "file") {
    const { error: e } = await (createAdminClient() as unknown as typeof db).rpc("tutor_save" as never, { p_id: id, p_pieces: withSounds(p.kind === "lecture" ? cutLecture(text) : cutNotes(text)), p_pages: null, p_error: null } as never);
    if (e) { await db.rpc("tutor_remove" as never, { p_id: id } as never); return { ok: false, error: "Couldn't add it. Try again." }; }
  }
  return { ok: true, id };
}
/** Our server reads one file; also used to try again. */
export async function readStudy(id: number): Promise<R> {
  const db = await open(); if (!db) return OFF;
  const { data } = await db.rpc("tutor_to_read" as never, { p_id: id } as never), t = data as unknown as { kind: string; key: string | null } | null;
  if (!t || t.kind !== "file" || !t.key) return { ok: false, error: "Not available." };
  const { fileStore } = await import("@/lib/files/store"), file = await (await fileStore("private"))?.get(t.key), kind = t.key.split(".").pop()!;
  if (!file) return { ok: false, error: "We couldn't find that file. Please add it again." };
  const r = await readFile(kind, file.size, file.body).catch(() => ({ error: "busy" }) as Awaited<ReturnType<typeof readFile>>);
  if (r.error === "busy" || r.error === "refused") return { ok: false, error: "Our reader is busy. Try again in a minute." };
  const { error } = await (createAdminClient() as unknown as typeof db).rpc("tutor_save" as never, { p_id: id, p_pieces: r.error ? [] : withSounds(r.pieces ?? []), p_pages: r.pages ?? null, p_error: r.error ? WHY[r.error] ?? "The file could not be read" : null } as never);
  if (error) return { ok: false, error: "Couldn't save what was read. Try again." };
  if (!r.error) { const { error: e } = await (createAdminClient() as unknown as typeof db).rpc("tutor_look_start" as never, { p_id: id, p_look: r.look ?? [] } as never); if (e) return { ok: false, error: "Couldn't save what was read. Try again." }; } // the pictures come next: /api/study/look
  return { ok: true };
}
export async function removeStudy(id: number): Promise<R> {
  const db = await open(); if (!db) return OFF;
  const { data } = await db.rpc("tutor_to_read" as never, { p_id: id } as never), key = (data as unknown as { key: string | null } | null)?.key;
  const { error } = await db.rpc("tutor_remove" as never, { p_id: id } as never);
  if (error) return { ok: false, error: said(error, "Couldn't remove it. Try again.") };
  if (key?.includes("/tutor/")) { const { deletePrivate } = await import("@/lib/r2"); await deletePrivate(key).catch(() => {}); }
  return { ok: true };
}
