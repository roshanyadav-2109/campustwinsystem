/** How attendance stands against what the institution itself asks for; the light at the top of a phone page follows it (owner, 1 Jan 2027).
    low: under the minimum. near: less than five points above it, or one subject is short. good: clear of it. */
export type Mood = "good" | "near" | "low";
export const moodOf = (pct: number, minimum: number, shortSubjects = 0): Mood => (pct < minimum ? "low" : pct < minimum + 5 && pct < 100 || shortSubjects > 0 ? "near" : "good");
