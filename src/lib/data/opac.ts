// Library OPAC and e-library (0847): reads for the signed-in catalogue, the e-library, the library desk and the public
// catalogue. Searching, the item page, reserving and the usage report are database functions (public.opac_*), which
// check the school and who is asking; the writes are in src/app/dashboard/library/opac-actions.ts. The generated database
// types do not know these functions yet, so the row types are written by hand here.
import { unstable_cache } from "next/cache";
import { untyped } from "@/lib/data/schedule";
import { createAdminClient } from "@/lib/supabase/admin";

export type OpacType = "book" | "reference" | "journal" | "thesis" | "audio_visual" | "other";
export const OPAC_TYPE: Record<OpacType, string> = {
  book: "Book", reference: "Reference", journal: "Journal", thesis: "Thesis", audio_visual: "Audio or video", other: "Other",
};
export const OPAC_PAGE = 20;
export const PUBLIC_PAGE = 20;

export type OpacRow = {
  id: number; title: string; author: string; publisher: string | null; isbn: string | null; category: string; subject: string | null;
  language: string | null; type: OpacType; year: number | null; shelf: string | null; rack: string | null; summary: string | null;
  copies: number; available: number; branch: string | null; added: string;
};
export type OpacPage = { total: number; rows: OpacRow[]; enabled?: boolean };
export type OpacFacets = { types: string[]; languages: string[]; subjects: string[] };
export type OpacQuery = { q: string; type: string; language: string; subject: string; available: boolean; sort: string; page: number };
export type OpacCopy = { no: number; status: "available" | "issued" | "repair" | "lost" | "withdrawn"; due_on: string | null };
export type OpacBook = Omit<OpacRow, "copies" | "added"> & {
  copies: number; out: number; waiting: number; expected_back: string | null; copy_list: OpacCopy[];
  /** only for a member who may reserve (a student, or a parent with a child chosen) */
  with_me?: boolean; mine?: { id: number; status: "waiting" | "ready"; position: number } | null;
};

export const ACCESS_LABEL: Record<string, string> = { open: "Open on the internet", campus: "On the campus network", login: "Login given by the library" };
export const AUDIENCE_LABEL: Record<string, string> = { all: "Everyone", staff: "Staff only", program: "One programme" };
export const KIND_LABEL: Record<string, string> = { ebook: "E-books", journal: "E-journals", database: "Databases", video: "Videos", lab: "Virtual labs", other: "Other" };
export const KIND_ORDER = ["database", "journal", "ebook", "video", "lab", "other"];

export type Resource = {
  id: number; kind: string; title: string; url: string; note: string | null; subject: string | null; provider: string | null; access: string;
  audience: string; programmeId: number | null; fileUrl: string | null; description: string | null; active: boolean;
};

type Row = Record<string, unknown>;
const str = (v: unknown) => (v == null || v === "" ? null : String(v));
const clamp = (s: unknown, n: number) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, n);

/** The search words and filters of a page address, made safe. */
export function readQuery(sp: Record<string, string | string[] | undefined>): OpacQuery {
  const one = (k: string) => { const v = sp[k]; return Array.isArray(v) ? v[0] : v; };
  const page = Math.floor(Number(one("page")));
  const sort = one("sort");
  return {
    q: clamp(one("q"), 120), type: clamp(one("type"), 20), language: clamp(one("lang"), 40), subject: clamp(one("subject"), 120),
    available: one("avail") === "1", sort: sort === "new" || sort === "year" ? sort : "title", page: Number.isFinite(page) && page > 0 ? Math.min(page, 4000) : 0,
  };
}

function toPage(v: unknown): OpacPage {
  const o = (v ?? {}) as { total?: number; rows?: OpacRow[]; enabled?: boolean };
  return { total: Number(o.total ?? 0), rows: Array.isArray(o.rows) ? o.rows : [], enabled: o.enabled };
}

// ------------------------------------------------------------------ members
export async function searchCatalogue(f: OpacQuery): Promise<OpacPage> {
  const db = await untyped();
  const { data, error } = await db.rpc("opac_search", {
    p_q: f.q || null, p_type: f.type || null, p_language: f.language || null, p_subject: f.subject || null,
    p_available: f.available, p_sort: f.sort, p_limit: OPAC_PAGE, p_offset: f.page * OPAC_PAGE,
  } as never);
  if (error) throw new Error(error.message);
  return toPage(data);
}

export async function getFacets(): Promise<OpacFacets> {
  const db = await untyped();
  const { data } = await db.rpc("opac_facets");
  const o = (data ?? {}) as Partial<OpacFacets>;
  return { types: o.types ?? [], languages: o.languages ?? [], subjects: o.subjects ?? [] };
}

export async function getNewArrivals(limit = 12): Promise<{ id: number; title: string; author: string; type: OpacType; added: string }[]> {
  const db = await untyped();
  const { data } = await db.rpc("opac_new_arrivals", { p_limit: limit } as never);
  return Array.isArray(data) ? data : [];
}

export async function getBook(id: number, student: number | null): Promise<OpacBook | null> {
  const db = await untyped();
  const { data, error } = await db.rpc("opac_book", { p_id: id, p_student: student } as never);
  if (error) throw new Error(error.message);
  return (data as OpacBook | null) ?? null;
}

function toResource(r: Row): Resource {
  return {
    id: Number(r.id), kind: String(r.kind), title: String(r.title), url: String(r.url), note: str(r.note), subject: str(r.subject), provider: str(r.provider),
    access: String(r.access ?? "open"), audience: String(r.audience ?? "all"), programmeId: r.programme_id == null ? null : Number(r.programme_id),
    fileUrl: str(r.file_url), description: str(r.description), active: r.active !== false,
  };
}

// The e-resources this person may see (the database rule limits them: active, and for their audience or programme).
export async function getResources(): Promise<Resource[]> {
  const db = await untyped();
  const { data, error } = await db.schema("ops").from("library_link")
    .select("id, kind, title, url, note, subject, provider, access, audience, programme_id, file_url, description, active").order("title").limit(1000);
  if (error) throw new Error(error.message);
  return ((data ?? []) as Row[]).map(toResource);
}

export async function getProgrammes(): Promise<{ id: number; label: string }[]> {
  const db = await untyped();
  const { data } = await db.from("programme").select("id, code, name").order("name").limit(300);
  return ((data ?? []) as Row[]).map((p) => ({ id: Number(p.id), label: `${p.name}${p.code ? ` (${p.code})` : ""}` }));
}

// ------------------------------------------------------------------ the library desk
export type DeskHold = { id: number; status: "waiting" | "ready"; createdAt: string; readyAt: string | null; bookId: number; title: string; author: string; studentName: string; admissionNo: string | null; position: number };

export async function getHoldQueue(): Promise<DeskHold[]> {
  const db = await untyped();
  const { data, error } = await db.schema("ops").from("library_hold")
    .select("id, status, created_at, ready_at, book_id, student_id").in("status", ["waiting", "ready"]).order("created_at").order("id").limit(500);
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as Row[];
  const bookIds = [...new Set(rows.map((r) => Number(r.book_id)))];
  const studentIds = [...new Set(rows.map((r) => Number(r.student_id)))];
  const [books, students] = await Promise.all([
    bookIds.length ? db.schema("ops").from("library_book").select("id, title, author").in("id", bookIds) : Promise.resolve({ data: [] as Row[] }),
    studentIds.length ? db.from("student").select("id, full_name, admission_no").in("id", studentIds) : Promise.resolve({ data: [] as Row[] }),
  ]);
  const bookBy = new Map(((books.data ?? []) as Row[]).map((b) => [Number(b.id), b]));
  const stuBy = new Map(((students.data ?? []) as Row[]).map((s) => [Number(s.id), s]));
  const place = new Map<number, number>();
  return rows.map((r) => {
    const b = bookBy.get(Number(r.book_id)); const s = stuBy.get(Number(r.student_id));
    const position = r.status === "waiting" ? (place.get(Number(r.book_id)) ?? 0) + 1 : 0;
    if (r.status === "waiting") place.set(Number(r.book_id), position);
    return {
      id: Number(r.id), status: r.status as "waiting" | "ready", createdAt: String(r.created_at), readyAt: str(r.ready_at), bookId: Number(r.book_id),
      title: String(b?.title ?? "Book"), author: String(b?.author ?? ""), studentName: String(s?.full_name ?? "Student"), admissionNo: str(s?.admission_no), position,
    };
  });
}

export type OpacSetting = { publicEnabled: boolean; intro: string };
export async function getOpacSetting(): Promise<OpacSetting> {
  const db = await untyped();
  const { data } = await db.schema("ops").from("library_opac_setting").select("public_enabled, public_intro").maybeSingle();
  const r = (data ?? {}) as Row;
  return { publicEnabled: r.public_enabled === true, intro: String(r.public_intro ?? "") };
}

export type UsageReport = {
  from: string; to: string;
  months: { month: string; kind: string; audience: string; n: number }[];
  resources: { id: number; title: string | null; kind: string | null; provider: string | null; n: number }[];
  resources_by_audience: Record<string, number>;
  loans: number; borrowers: number; visits: number; titles: number; resources_listed: number;
};
export async function getUsageReport(from: string | null, to: string | null): Promise<UsageReport> {
  const db = await untyped();
  const { data, error } = await db.rpc("library_usage_report", { p_from: from, p_to: to } as never);
  if (error) throw new Error(error.message);
  return data as UsageReport;
}

// ------------------------------------------------------------------ the public catalogue (no sign-in)
// Only the server's service role may call these functions; they refuse unless the library switched the public
// catalogue on. The answers are kept for a short time, so the same search repeated does not reach the database again.
export type PublicInfo = { enabled: boolean; intro?: string | null; facets?: OpacFacets };

export async function getPublicInfo(schoolId: number): Promise<PublicInfo> {
  return unstable_cache(async () => {
    const { data } = await createAdminClient().rpc("opac_public_info" as never, { p_school: schoolId } as never);
    return (data as PublicInfo | null) ?? { enabled: false };
  }, ["opac-public-info", String(schoolId)], { revalidate: 120 })();
}

export async function searchPublic(schoolId: number, f: OpacQuery): Promise<OpacPage> {
  const args = { p_school: schoolId, p_q: f.q || null, p_type: f.type || null, p_language: f.language || null, p_subject: f.subject || null,
    p_available: f.available, p_sort: f.sort, p_limit: PUBLIC_PAGE, p_offset: Math.min(f.page, 100) * PUBLIC_PAGE };
  return unstable_cache(async () => {
    const { data, error } = await createAdminClient().rpc("opac_public_search" as never, args as never);
    if (error) throw new Error(error.message);
    return toPage(data);
  }, ["opac-public-search", JSON.stringify(args)], { revalidate: 30 })();
}

export async function getPublicBook(schoolId: number, id: number): Promise<OpacBook | null> {
  return unstable_cache(async () => {
    const { data } = await createAdminClient().rpc("opac_public_book" as never, { p_school: schoolId, p_id: id } as never);
    return (data as OpacBook | null) ?? null;
  }, ["opac-public-book", String(schoolId), String(id)], { revalidate: 30 })();
}
