"use server";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { revalidatePath } from "next/cache";
import { getOpsCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { dbError, intOrNull, numOrNull, str } from "@/lib/act";
import type { ActionResult } from "@/components/action-form";
import type { SheetResult } from "@/lib/library/sheet-import";

// Library actions (package D). Each one calls a 0318 function (or writes a table under 0318's row security) in the
// person's own session; the database checks the branch. Checks here only give clearer messages.

async function db() {
  const ctx = await getOpsCtx();
  return { ctx, ldb: loose(ctx.db) };
}
const id = (f: FormData, k: string) => intOrNull(str(f, k));
const refresh = () => revalidatePath("/library", "layout");

async function call(fn: string, args: Record<string, unknown>, ok: string, fail: string): Promise<ActionResult> {
  const { ctx, ldb } = await db();
  if (ctx.readOnly) return { error: "You can look here, but not change anything." };
  const { error } = await ldb.rpc(fn, args);
  if (error) return { error: dbError(error, fail) };
  refresh();
  return { ok };
}

// ---------------------------------------------------------------- issue desk (called from the desk screen directly)
export type Member = { kind: "student" | "staff"; id: number; name: string; detail: string };
export type MemberState = Member & { limit: number; loan_days: number; open: number; overdue: number; fines_due: number; ready_holds: string[] };
type Res<T> = { ok: true; data: T } | { ok: false; error: string };

export async function findMembers(q: string): Promise<Member[]> {
  const { ldb } = await db();
  const { data } = await ldb.rpc("ops_find_member", { p_q: String(q ?? "").slice(0, 60) });
  return ((data ?? []) as any[]).map((r) => ({ kind: r.kind, id: Number(r.id), name: r.name, detail: r.detail ?? "" }));
}

export async function scanCode(branch: number, code: string): Promise<Res<any>> {
  const { ldb } = await db();
  const { data, error } = await ldb.rpc("ops_lib_lookup", { p_code: String(code ?? "").slice(0, 300) });
  if (error) return { ok: false, error: dbError(error, "Could not read the code.") };
  return { ok: true, data: { ...data, branch } };
}

export async function memberState(branch: number, kind: string, memberId: number): Promise<Res<{ member: MemberState; loans: any[] }>> {
  const { ldb } = await db();
  const [m, l] = await Promise.all([
    ldb.rpc("ops_lib_member", { p_branch: branch, p_kind: kind, p_id: memberId }),
    ldb.rpc("ops_lib_loans", { p_branch: null, p_view: "member", p_member_kind: kind, p_member_id: memberId }),
  ]);
  if (m.error) return { ok: false, error: dbError(m.error, "Could not open this member.") };
  return { ok: true, data: { member: { ...m.data, id: Number(m.data.id), fines_due: Number(m.data.fines_due) }, loans: l.data ?? [] } };
}

export async function issueBook(branch: number, kind: string, memberId: number, code: string, note: string): Promise<Res<{ due_on: string; title: string }>> {
  const { ctx, ldb } = await db();
  if (ctx.readOnly) return { ok: false, error: "You can look here, but not change anything." };
  if (!String(code ?? "").trim()) return { ok: false, error: "Scan the copy or type the accession number." };
  const { data, error } = await ldb.rpc("ops_lib_issue", { p_branch: branch, p_member_kind: kind, p_member_id: memberId, p_code: String(code).slice(0, 120), p_note: String(note ?? "").slice(0, 300) || null });
  if (error) return { ok: false, error: dbError(error, "The book could not be lent.") };
  refresh();
  return { ok: true, data };
}

export async function returnByCode(code: string): Promise<Res<{ title: string; days_late: number; fine: number; member: string; hold_ready: boolean }>> {
  const { ctx, ldb } = await db();
  if (ctx.readOnly) return { ok: false, error: "You can look here, but not change anything." };
  if (!String(code ?? "").trim()) return { ok: false, error: "Scan the copy." };
  const { data, error } = await ldb.rpc("ops_lib_return", { p_issue: null, p_code: String(code).slice(0, 120) });
  if (error) return { ok: false, error: dbError(error, "The book could not be taken back.") };
  refresh();
  return { ok: true, data: { ...data, fine: Number(data.fine) } };
}

// ---------------------------------------------------------------- forms
export async function returnLoan(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { ctx, ldb } = await db();
  if (ctx.readOnly) return { error: "You can look here, but not change anything." };
  const { data, error } = await ldb.rpc("ops_lib_return", { p_issue: id(f, "issue"), p_code: null });
  if (error) return { error: dbError(error, "The book could not be taken back.") };
  refresh();
  const fine = Number(data?.fine ?? 0);
  return { ok: fine > 0 ? `Taken back. ${data.days_late} days late: fine ₹${fine}.` : "Taken back." + (data?.hold_ready ? " A reservation is now ready." : "") };
}
// 0651: the borrower lost the book: the loan closes, the copy is marked lost, the late fine plus the replacement cost is due
export async function lostLoan(_: ActionResult, f: FormData): Promise<ActionResult> {
  const charge = Number(str(f, "charge").replace(/[₹,\s]/g, ""));
  if (!Number.isFinite(charge) || charge < 0) return { error: "Enter the replacement cost (0 if the borrower brings a new copy)." };
  return call("ops_lib_lost", { p_issue: id(f, "issue"), p_charge: charge, p_note: str(f, "note") || null }, "Recorded as lost. The charge is under Fines to collect.", "Could not record the loss.");
}
export async function renewLoan(_: ActionResult, f: FormData): Promise<ActionResult> {
  return call("ops_lib_renew", { p_issue: id(f, "issue") }, "Renewed.", "Could not renew.");
}
export async function settleFine(_: ActionResult, f: FormData): Promise<ActionResult> {
  const act = str(f, "act");
  if (act === "waived" && !str(f, "note")) return { error: "Write why the fine is waived." };
  // 0422 (D-H4): "paid" carries the amount received (the full fine); the database refuses one's own fine
  const amount = act === "paid" ? Number(str(f, "amount").replace(/[₹,\s]/g, "")) : null;
  if (act === "paid" && !(amount !== null && Number.isFinite(amount) && amount > 0)) return { error: "Enter the amount received." };
  return call("ops_lib_fine", { p_issue: id(f, "issue"), p_action: act, p_note: str(f, "note") || null, p_amount: amount }, act === "waived" ? "Fine waived." : "Fine marked paid.", "Could not save.");
}
export async function holdAction(_: ActionResult, f: FormData): Promise<ActionResult> {
  const act = str(f, "act");
  return call("ops_lib_hold", { p_id: id(f, "hold"), p_action: act }, act === "collected" ? "Handed over." : "Reservation cancelled.", "Could not save.");
}

// ---------------------------------------------------------------- door
export async function doorScan(branch: number, code: string): Promise<Res<{ name: string; detail?: string; direction: "in" | "out" }>> {
  const { ctx, ldb } = await db();
  if (ctx.readOnly) return { ok: false, error: "You can look here, but not change anything." };
  const { data, error } = await ldb.rpc("ops_lib_door", { p_branch: branch, p_code: String(code ?? "").slice(0, 300), p_guest: null });
  if (error) return { ok: false, error: dbError(error, "Could not record.") };
  if (data?.error) return { ok: false, error: data.error === "Not a member card" ? "This is not a member card of this campus." : String(data.error) };
  refresh();
  return { ok: true, data };
}
export async function doorGuest(_: ActionResult, f: FormData): Promise<ActionResult> {
  if (!str(f, "guest")) return { error: "Write the guest's name." };
  return call("ops_lib_door", { p_branch: id(f, "branch"), p_code: null, p_guest: str(f, "guest").slice(0, 80) }, "Guest signed in.", "Could not record.");
}
export async function doorOut(_: ActionResult, f: FormData): Promise<ActionResult> {
  return call("ops_lib_door_out", { p_visit: id(f, "visit") }, "Signed out.", "Could not record.");
}

// ---------------------------------------------------------------- catalogue
function bookFields(f: FormData) {
  return {
    accession_no: str(f, "accession").slice(0, 40), title: str(f, "title").slice(0, 200), author: str(f, "author").slice(0, 120),
    publisher: str(f, "publisher").slice(0, 120) || null, isbn: str(f, "isbn").replace(/[^0-9Xx-]/g, "").slice(0, 20) || null,
    category: str(f, "category").slice(0, 60) || "General", language: str(f, "language").slice(0, 40) || null, shelf: str(f, "shelf").slice(0, 40) || null,
  };
}
export async function saveBook(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { ctx, ldb } = await db();
  if (ctx.readOnly) return { error: "You can look here, but not change anything." };
  const b = bookFields(f);
  const copies = intOrNull(str(f, "copies"));
  if (!b.accession_no || !b.title || !b.author) return { error: "Accession number, title and author are needed." };
  if (copies === null || copies < 0 || copies > 9999) return { error: "Copies is a number from 0 to 9999." };
  const bookId = id(f, "id");
  if (bookId) {
    const { count } = await ldb.schema("ops").from("library_issue").select("id", { count: "exact", head: true }).eq("book_id", bookId).is("returned_on", null);
    if ((count ?? 0) > copies) return { error: `${count} copies are out, so the total cannot be less than ${count}.` };
    const { data, error } = await ldb.schema("ops").from("library_book").update({ ...b, copies_total: copies }).eq("id", bookId).select("id");
    if (error) return { error: error.code === "23505" ? "Another book already has this accession number." : dbError(error, "Could not save the book.") };
    if (!data?.length) return { error: "You cannot change this book (it belongs to another branch)." };
  } else {
    const { error } = await ldb.schema("ops").from("library_book").insert({ ...b, copies_total: copies, library_branch_id: id(f, "branch"), added_by: ctx.staff.id });
    if (error) return { error: error.code === "23505" ? "A book with this accession number is already in the catalogue." : dbError(error, "Could not add the book.") };
  }
  refresh();
  return { ok: bookId ? "Book saved." : "Book added." };
}
export async function setBookActive(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { ctx, ldb } = await db();
  if (ctx.readOnly) return { error: "You can look here, but not change anything." };
  const { data, error } = await ldb.schema("ops").from("library_book").update({ is_active: str(f, "active") === "1" }).eq("id", id(f, "id")).select("id");
  if (error || !data?.length) return { error: dbError(error, "Could not change the book.") };
  refresh();
  return { ok: str(f, "active") === "1" ? "Back in the catalogue." : "Withdrawn from the catalogue." };
}
export async function moveBook(_: ActionResult, f: FormData): Promise<ActionResult> {
  return call("ops_lib_move_book", { p_book: id(f, "id"), p_to: id(f, "to") }, "Moved to the other branch, with its copies.", "Could not move the book.");
}
export async function addCopy(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { ctx, ldb } = await db();
  if (ctx.readOnly) return { error: "You can look here, but not change anything." };
  const book = id(f, "book");
  const tag = str(f, "tag").replace(/\s/g, "").toUpperCase(); const barcode = str(f, "barcode");
  if (!tag && !barcode) return { error: "Give a barcode or an RFID tag." };
  const { data: last } = await ldb.schema("ops").from("library_copy").select("copy_no").eq("book_id", book).order("copy_no", { ascending: false }).limit(1);
  const next = Number(last?.[0]?.copy_no ?? 0) + 1;
  const { error } = await ldb.schema("ops").from("library_copy").insert({ book_id: book, copy_no: intOrNull(str(f, "copy_no")) ?? next, rfid_tag: tag || null, barcode: barcode || null });
  if (error) return { error: error.code === "23505" ? "This tag, barcode or copy number is already used." : dbError(error, "Could not add the copy.") };
  refresh();
  return { ok: "Copy added." };
}
export async function setCopyStatus(_: ActionResult, f: FormData): Promise<ActionResult> {
  const status = str(f, "status");
  if (!["available", "lost", "repair", "withdrawn"].includes(status)) return { error: "Choose a status." };
  // 0425 (D-M1): through the database (lost / withdrawn by the branch head; never a copy that is out)
  return call("opsg_lib_copy_status", { p_copy: id(f, "copy"), p_status: status, p_note: str(f, "note").slice(0, 200) || null }, "Copy updated.", "Could not change the copy (a copy that is out is taken back at the desk first).");
}
// 0424: one copy to another branch (library head), online links per title
export async function moveCopy(_: ActionResult, f: FormData): Promise<ActionResult> {
  if (!str(f, "reason")) return { error: "Write why the copy moves." };
  return call("opsg_lib_copy_move", { p_copy: id(f, "copy"), p_to: id(f, "to"), p_reason: str(f, "reason").slice(0, 200) }, "The copy moved to the other branch.", "Could not move the copy.");
}
export async function saveLink(_: ActionResult, f: FormData): Promise<ActionResult> {
  const url = str(f, "url");
  if (!/^https?:\/\/\S+$/i.test(url)) return { error: "Give a web address starting with https://" };
  return call("opsg_lib_link_save", { p_book: id(f, "book"), p_label: str(f, "label").slice(0, 120), p_url: url.slice(0, 1000), p_kind: str(f, "kind") || "ebook" }, "Link added.", "Could not add the link.");
}
export async function deleteLink(_: ActionResult, f: FormData): Promise<ActionResult> {
  return call("opsg_lib_link_delete", { p_id: id(f, "id") }, "Link removed.", "Could not remove the link.");
}

export async function importBooks(branch: number, rows: Record<string, string>[]): Promise<SheetResult> {
  const { ctx, ldb } = await db();
  if (ctx.readOnly) return { error: "You can look here, but not change anything." };
  if (!Array.isArray(rows) || !rows.length || rows.length > 2000) return { error: "Send 1 to 2000 rows." };
  const errors: { row: number; text: string }[] = []; const clean: any[] = []; const seen = new Set<string>();
  rows.forEach((r, i) => {
    const acc = String(r.accession ?? "").trim().slice(0, 40); const title = String(r.title ?? "").trim().slice(0, 200); const author = String(r.author ?? "").trim().slice(0, 120);
    const copies = r.copies ? Number(r.copies) : 1;
    if (!acc || !title || !author) return errors.push({ row: i + 1, text: "Accession number, title and author are needed" });
    if (!Number.isInteger(copies) || copies < 0 || copies > 9999) return errors.push({ row: i + 1, text: "Copies must be a whole number" });
    if (seen.has(acc)) return errors.push({ row: i + 1, text: "Accession number appears twice in the file" });
    seen.add(acc);
    clean.push({ accession_no: acc, title, author, publisher: r.publisher?.slice(0, 120) || null, isbn: r.isbn?.replace(/[^0-9Xx-]/g, "").slice(0, 20) || null,
      category: r.category?.slice(0, 60) || "General", language: r.language?.slice(0, 40) || null, shelf: r.shelf?.slice(0, 40) || null,
      subject: r.subject?.slice(0, 120) || null, rack: r.rack?.slice(0, 40) || null, publication_year: Number(r.publication_year) || null,
      material_type: r.material_type || "book", summary: r.summary?.slice(0, 600) || null,
      copies_total: copies, library_branch_id: branch, added_by: ctx.staff.id });
  });
  let added = 0;
  if (clean.length) {
    const { data, error } = await ldb.schema("ops").from("library_book").upsert(clean, { onConflict: "school_id,accession_no", ignoreDuplicates: true }).select("id");
    if (error) return { error: dbError(error, "The books could not be added. Check the rows and try again.") };
    added = data?.length ?? 0;
  }
  refresh();
  const skipped = clean.length - added;
  return { ok: added, failed: errors.length, extra: skipped ? `${skipped} already in the catalogue (left as they were)` : undefined, errors };
}

// ---------------------------------------------------------------- tags file
export async function importTags(branch: number, rows: Record<string, string>[], fileName: string): Promise<SheetResult> {
  const { ctx, ldb } = await db();
  if (ctx.readOnly) return { error: "You can look here, but not change anything." };
  if (!Array.isArray(rows) || !rows.length) return { error: "The file has no rows." };
  const payload = rows.slice(0, 5000).map((r) => ({ accession: String(r.accession ?? "").slice(0, 60), tag: String(r.tag ?? "").slice(0, 80), barcode: String(r.barcode ?? "").slice(0, 80), copy_no: String(r.copy_no ?? "").slice(0, 6) }));
  const { data, error } = await ldb.rpc("ops_lib_rfid_import", { p_branch: branch, p_file: String(fileName ?? "file").slice(0, 160), p_rows: payload });
  if (error) return { error: dbError(error, "The file could not be loaded.") };
  refresh();
  return { ok: Number(data.ok), failed: Number(data.failed), errors: ((data.errors ?? []) as any[]).map((e) => ({ row: Number(e.row), text: `${e.error}${e.accession ? ` (${e.accession}${e.tag ? `, ${e.tag}` : ""})` : ""}` })) };
}

// ---------------------------------------------------------------- stock check
export async function checkStart(_: ActionResult, f: FormData): Promise<ActionResult> {
  return call("ops_lib_check_start", { p_branch: id(f, "branch"), p_note: str(f, "note") || null }, "Stock check started. Scan the copies on the shelves.", "Could not start.");
}
export async function checkScan(check: number, codes: string[]): Promise<Res<{ added: number; unknown: number; other_branch: number; seen: number }>> {
  const { ctx, ldb } = await db();
  if (ctx.readOnly) return { ok: false, error: "You can look here, but not change anything." };
  const list = codes.map((c) => String(c ?? "").trim()).filter(Boolean).slice(0, 2000);
  if (!list.length) return { ok: false, error: "Nothing scanned." };
  const { data, error } = await ldb.rpc("ops_lib_check_scan", { p_check: check, p_codes: list });
  if (error) return { ok: false, error: dbError(error, "Could not record the scan.") };
  return { ok: true, data };
}
export async function checkClose(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { ctx, ldb } = await db();
  if (ctx.readOnly) return { error: "You can look here, but not change anything." };
  const { data, error } = await ldb.rpc("ops_lib_check_close", { p_check: id(f, "check"), p_mark_lost: str(f, "lost") === "1" });
  if (error) return { error: dbError(error, "Could not close the check.") };
  refresh();
  return { ok: `Closed: ${data.seen} seen, ${data.missing} missing.` };
}

// ---------------------------------------------------------------- rules
export async function saveRule(_: ActionResult, f: FormData): Promise<ActionResult> {
  const n = (k: string) => intOrNull(str(f, k));
  const fine = numOrNull(str(f, "fine")); const cap = str(f, "cap") ? numOrNull(str(f, "cap")) : null;
  const vals = [n("ls"), n("lf"), n("ms"), n("mf"), n("ren")];
  if (vals.some((v) => v === null) || fine === null || fine < 0 || (cap !== null && cap < 0)) return { error: "Fill every number (the fine limit may be left empty)." };
  return call("ops_lib_save_rule", { p_branch: id(f, "branch"), p_loan_student: vals[0], p_loan_staff: vals[1], p_max_student: vals[2], p_max_staff: vals[3],
    p_fine: fine, p_cap: cap, p_renewals: vals[4] }, "Rules saved.", "Could not save the rules (loan days 1 to 365, books 0 to 50, renewals 0 to 10).");
}
export async function clearRule(_: ActionResult, f: FormData): Promise<ActionResult> {
  return call("ops_lib_clear_rule", { p_branch: id(f, "branch") }, "This branch now follows the campus rules.", "Could not change the rules.");
}
