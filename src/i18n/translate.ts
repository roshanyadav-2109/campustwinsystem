import { englishMessages, type PartialMessages } from "./index";

type Vars = Record<string, string | number>;

// Resolve a dotted key ("progress.title") and interpolate {name} placeholders.
const lookup = (messages: unknown, key: string): unknown =>
  key.split(".").reduce<unknown>(
    (acc, part) => (acc && typeof acc === "object" ? (acc as Record<string, unknown>)[part] : undefined),
    messages,
  );

// Colleges and universities never see "school": the same message says college or university (English wording only).
export type InstWord = "school" | "college" | "university";
export function instWord(edition?: string | null): InstWord { return edition === "college" || edition === "university" ? edition : "school"; }
export function higherWords(str: string, edition?: string | null): string {
  const w = instWord(edition);
  if (w === "school" || !/school/i.test(str)) return str;
  const cap = w[0].toUpperCase() + w.slice(1);
  // "previous school", "another school" and the like are about a different school: keep them
  // Names are data, not wording: "Delhi Public School", "St. Xavier's School", "School of Engineering" stay as typed
  return str.replace(/\b(previous|another|other|former|earlier|last) school\b/gi, "$1\u0001")
    .replace(/\bSchool(?= of\b)/g, "\u0002")
    .replace(/\b((?!(?:Whole|This|Your|The|My|Our|A|An|Each|Every|Per|Any|All|New|Same)\b)[A-Z][\w'.&-]*) School\b/g, "$1 \u0002")
    .replace(/\bschool days\b/g, "working days").replace(/\bSchool days\b/g, "Working days")
    .replace(/\bSchool year\b/g, "Academic year").replace(/\bschool year\b/g, "academic year")
    .replace(/\bSchool\b/g, cap).replace(/\bschool\b/g, w)
    .replace(/\u0001/g, " school")
    .replace(/\u0002/g, "School");
}

export function makeT(messages: PartialMessages, edition?: string | null) {
  // each distinct message is reworded once per t(): the same text is never run through the regexes twice
  const worded = new Map<string, string>();
  const reword = (str: string) => { let r = worded.get(str); if (r === undefined) { r = higherWords(str, edition); worded.set(str, r); } return r; };
  return function t(key: string, vars?: Vars): string {
    // Fall back to English before falling back to the key itself: a missing
    // translation should read as English, never as "transport.title".
    const raw = lookup(messages, key) ?? lookup(englishMessages, key);
    let str = typeof raw === "string" ? raw : key;
    if (vars) for (const [k, v] of Object.entries(vars)) str = str.replaceAll(`{${k}}`, String(v));
    return instWord(edition) !== "school" && !key.startsWith("common.app") ? reword(str) : str;
  };
}

export type TFunction = ReturnType<typeof makeT>;
