import "server-only";
import type { Session } from "@/lib/session";
import { getMyChildren } from "@/lib/data/analytics";
import { chosenChildCookie } from "@/lib/chosen-child-server";
import { numParam } from "@/lib/utils";

/** The child a parent is looking at in the library (from ?child=, else the one chosen last, else the first); null for anyone else. */
export async function libraryChild(session: Session, sp: Record<string, string | string[] | undefined>): Promise<{ child: number | null; children: { id: number; full_name: string }[] }> {
  if (session.role !== "guardian") return { child: null, children: [] };
  const children = await getMyChildren();
  const asked = numParam(sp.child) ?? await chosenChildCookie();
  return { child: children.find((c) => c.id === asked)?.id ?? children[0]?.id ?? null, children };
}

/** Who may run the library here (the office, or a Librarian position); the database agrees (app.is_library). */
export const runsLibrary = (s: Session) => !!s.staffId && (s.staffRole === "office" || s.accessTypes.includes("librarian"));
