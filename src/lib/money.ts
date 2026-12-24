import type { Session } from "@/lib/session";

/** Owner, 25 Dec 2026: a principal (the head who is not management) sees no money of the institution, only their own salary in
 *  Eternity HR. Management keeps it, and so does a head who is also given the finance head position. */
export const seesMoney = (s: Pick<Session, "isHead" | "staffRole" | "accessTypes">) => !s.isHead || s.staffRole === "management" || s.accessTypes.includes("finance_head");
