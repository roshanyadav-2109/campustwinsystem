// Application forms: shared types, link building, and the file checks for answers. Pure (no server-only), so tests can import it.
export type QKind = "short_text" | "long_text" | "number" | "date" | "single" | "multi" | "yes_no" | "file";
export const QUESTION_KINDS: [QKind, string][] = [
  ["short_text", "Short answer"], ["long_text", "Long answer"], ["number", "Number"], ["date", "Date"],
  ["single", "Choose one"], ["multi", "Choose several"], ["yes_no", "Yes or no"], ["file", "File upload"],
];
export const KIND_LABEL: Record<string, string> = Object.fromEntries(QUESTION_KINDS);
export type Mode = "required" | "optional" | "hidden";
export const BUILTIN_FIELDS: [string, string][] = [
  ["phone", "Phone"], ["employer", "Present employer"], ["experience", "Years of experience"],
  ["qualification", "Highest qualification"], ["cover", "A few words about you"], ["resume", "Resume"],
];
export type PublicQuestion = { id: number; label: string; help: string | null; kind: QKind; required: boolean; options: string[] };
export type PublicForm = { published: boolean; intro?: string | null; builtin?: Record<string, Mode>; questions?: PublicQuestion[] };
export type DraftQuestion = {
  id?: number; label: string; help: string; kind: QKind; required: boolean; options: string[];
  on_fail: "none" | "flag" | "reject"; ok_values: string[]; min_num: string; max_num: string;
};

export const ANSWER_FILE_MAX = 5 * 1024 * 1024;
export const ANSWER_FILE_TYPES = ["application/pdf", "application/msword", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "image/jpeg", "image/png"];

// A link tag such as ?src=naukri: lower-case letters, digits, dash, underscore, up to 30. Anything else is dropped (same rule as the database).
export function cleanSrc(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const s = v.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 30).toLowerCase();
  return s || null;
}

const withSrc = (url: string, src?: string | null) => {
  const s = cleanSrc(src);
  return s ? `${url}${url.includes("?") ? "&" : "?"}src=${s}` : url;
};
export const applyLink = (origin: string, sub: string, opening: number, src?: string | null) => withSrc(`${origin}/careers/${sub}/${opening}`, src);
export const shortLink = (origin: string, code: string, src?: string | null) => withSrc(`${origin}/j/${code}`, src);
export const embedLink = (origin: string, sub: string, opening: number, src?: string | null) => withSrc(`${origin}/careers/${sub}/embed/${opening}`, src);
export const embedSnippet = (origin: string, sub: string, opening: number, title: string) =>
  `<iframe src="${embedLink(origin, sub, opening)}" title="${title.replace(/[<>"&]/g, "")}" width="100%" height="900" style="border:0;max-width:760px" loading="lazy"></iframe>`;

// What a file really is, from its first bytes: PDF, Word (docx / doc), JPEG or PNG.
export function sniffAnswerFile(b: Uint8Array): string | null {
  const at = (i: number) => b[i];
  if (b.length > 4 && at(0) === 0x25 && at(1) === 0x50 && at(2) === 0x44 && at(3) === 0x46) return "application/pdf";
  if (b.length > 4 && at(0) === 0x50 && at(1) === 0x4b && at(2) === 0x03 && at(3) === 0x04) return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  if (b.length > 8 && at(0) === 0xd0 && at(1) === 0xcf && at(2) === 0x11 && at(3) === 0xe0) return "application/msword";
  if (b.length > 3 && at(0) === 0xff && at(1) === 0xd8 && at(2) === 0xff) return "image/jpeg";
  if (b.length > 8 && at(0) === 0x89 && at(1) === 0x50 && at(2) === 0x4e && at(3) === 0x47) return "image/png";
  return null;
}

// Turns what the HR builder holds into what hr.save_form takes.
export function questionsPayload(qs: DraftQuestion[]) {
  return qs.map((q) => ({
    id: q.id ?? null, label: q.label.trim(), help: q.help.trim() || null, kind: q.kind, required: q.required,
    options: q.kind === "single" || q.kind === "multi" ? q.options.map((o) => o.trim()).filter(Boolean) : [],
    on_fail: ["single", "multi", "yes_no", "number"].includes(q.kind) ? q.on_fail : "none",
    ok_values: q.ok_values, min_num: q.kind === "number" && q.min_num.trim() ? Number(q.min_num) : null, max_num: q.kind === "number" && q.max_num.trim() ? Number(q.max_num) : null,
  }));
}
