import "server-only";
import { getSession } from "@/lib/session";
import { higherWords } from "@/i18n/translate";

/** Wording for server action messages: "school" becomes college/university for those editions.
 *  getSession is cached per request, and every action has read it already to check the caller, so this costs nothing extra. */
export async function hw(msg: string): Promise<string> {
  const s = await getSession();
  return higherWords(msg, s?.school.edition);
}
