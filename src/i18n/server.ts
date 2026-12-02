import { cookies } from "next/headers";
import { getDictionary, defaultLocale, isLocale, LOCALE_COOKIE, type Locale } from "./index";
import { makeT } from "./translate";

// Read the active locale from the cookie (server components / actions).
export async function getLocale(): Promise<Locale> {
  const store = await cookies();
  const v = store.get(LOCALE_COOKIE)?.value;
  return isLocale(v) ? v : defaultLocale;
}

// Pass session.school.edition where the caller already has the session (dashboard pages): colleges and universities
// then get college/university wording. Without it (login and other public pages) no session is read.
export async function getT(edition?: string | null) {
  const locale = await getLocale();
  return { locale, t: makeT(getDictionary(locale), edition) };
}
