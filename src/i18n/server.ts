import { cookies } from "next/headers";
import { getDictionary, defaultLocale, isLocale, LOCALE_COOKIE, type Locale } from "./index";
import { makeT, instWord } from "./translate";
import { getSession } from "@/lib/session";

// Read the active locale from the cookie (server components / actions).
export async function getLocale(): Promise<Locale> {
  const store = await cookies();
  const v = store.get(LOCALE_COOKIE)?.value;
  return isLocale(v) ? v : defaultLocale;
}

export async function getT() {
  const locale = await getLocale();
  // colleges and universities read "college" / "university" where the message says "school" (getSession is cached per request)
  const edition = (await getSession().catch(() => null))?.school.edition;
  return { locale, t: makeT(getDictionary(locale), edition), inst: instWord(edition) };
}
