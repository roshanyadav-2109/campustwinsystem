import "server-only";
import { cookies } from "next/headers";

// The parent's chosen child as the browser last sent it (cookie set with the choice, src/lib/chosen-child.ts).
// For a page opened without ?child= (a payment return, an old bookmark): use it only if it is one of the
// parent's own children, which the page checks.
export async function chosenChildCookie(): Promise<number | null> {
  const n = Number((await cookies()).get("ct-child")?.value);
  return Number.isInteger(n) && n > 0 ? n : null;
}
