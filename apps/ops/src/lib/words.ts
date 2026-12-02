// Institution wording: schools see "school", colleges "college", universities "university".
// Copied from CampusTwin's higherWords; works on text only, no extra reads.
export type InstWord = "school" | "college" | "university";

export function instWordOf(s: { institutionType: string | null; universityId: number | null }): InstWord {
  if (s.institutionType === "university") return "university";
  if (s.institutionType === "college" || s.universityId) return "college";
  return "school";
}

export function higherWords(str: string, w: InstWord): string {
  if (w === "school" || !/school/i.test(str)) return str;
  const cap = w[0].toUpperCase() + w.slice(1);
  return str.replace(/\b(previous|another|other|former|earlier|last) school\b/gi, "$1\u0001")
    .replace(/\bSchool(?= of\b)/g, "\u0002")
    .replace(/\b((?!(?:Whole|This|Your|The|My|Our|A|An|Each|Every|Per|Any|All|New|Same)\b)[A-Z][\w'.&-]*) School\b/g, "$1 \u0002")
    .replace(/\bschool days\b/g, "working days").replace(/\bSchool days\b/g, "Working days")
    .replace(/\bSchool year\b/g, "Academic year").replace(/\bschool year\b/g, "academic year")
    .replace(/\bSchool\b/g, cap).replace(/\bschool\b/g, w)
    .replace(/\u0001/g, " school")
    .replace(/\u0002/g, "School");
}

/** Wording for one institution: w(ctx.school)("No school year is open yet.") */
export const wordsFor = (s: { institutionType: string | null; universityId: number | null }) => {
  const w = instWordOf(s);
  return (str: string) => higherWords(str, w);
};
