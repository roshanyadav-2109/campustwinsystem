// The terms of a college's or university's year: odd and even semesters (as almost everywhere), three trimesters, or four quarters.
// The same words as app.term_label in the database (1118).
const WORD: Record<string, string> = { odd: "Odd semester", even: "Even semester", summer: "Summer semester" };
export const termName = (kind: string) => WORD[kind] ?? (kind.startsWith("tri") ? `Trimester ${kind.slice(3)}` : kind.startsWith("qtr") ? `Quarter ${kind.slice(3)}` : kind);
/** the name inside a sentence: "the odd semester", "trimester 1" */
export const termInText = (kind: string) => (kind in WORD ? `the ${termName(kind).toLowerCase()}` : termName(kind).toLowerCase());
/** its place in the year: odd 1, even and summer 2 */
export const termNo = (kind: string) => (kind === "odd" ? 1 : kind === "even" || kind === "summer" ? 2 : Number(kind.slice(3)) || 1);
/** the kinds a year of so many terms has */
export const termKinds = (terms: number) => (terms === 3 ? ["tri1", "tri2", "tri3"] : terms === 4 ? ["qtr1", "qtr2", "qtr3", "qtr4"] : ["odd", "even", "summer"]);
/** the terms marks are given in, numbered from 1 */
export const markTerms = (terms: number) => termKinds(terms).filter((k) => k !== "summer").map(termName);
