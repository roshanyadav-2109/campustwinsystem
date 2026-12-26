// ─── School identity ─────────────────────────────────────────────────────────
// Single source of truth for everything school-specific in the UI. Every value
// is overridable with a NEXT_PUBLIC_* env var so the same codebase can be
// deployed for another school without touching any component.
//
// NEXT_PUBLIC_* vars are inlined at BUILD time, so each deployment must be
// built with its own values (Vercel: set them on the project, then redeploy).
//
//   NEXT_PUBLIC_SCHOOL_NAME         "CampusTwin"
//   NEXT_PUBLIC_SCHOOL_PLACE        ""                    (sub-line; may be empty)
//   NEXT_PUBLIC_SCHOOL_SHORT_NAME   "CampusTwin"          (browser title)
//   NEXT_PUBLIC_SCHOOL_MONOGRAM     "CT"                  (emblem fallback, 2 letters)
//   NEXT_PUBLIC_SCHOOL_LOGO         ""                    (file in public/; empty = monogram)
//   NEXT_PUBLIC_SCHOOL_LOGIN_IMAGE  ""  (sign-in hero photo; empty = branded panel)
//   NEXT_PUBLIC_SCHOOL_LOGIN_VIDEO_ID  ""  (silent looping sign-in film; empty = none)
//
// Every institution brings its own name, logo and film from its database row (brand-server.ts, session.ts). These defaults
// are only the neutral CampusTwin fallback: never one real institution's emblem or name.

const pick = (v: string | undefined, fallback: string) => (v && v.trim()) || fallback;

const name = pick(process.env.NEXT_PUBLIC_SCHOOL_NAME, "CampusTwin");
const place = (process.env.NEXT_PUBLIC_SCHOOL_PLACE ?? "").trim();

export const SCHOOL = {
  /** Primary name, e.g. "Kendriya Vidyalaya No 1". */
  name,
  /** Sub-line under the name, e.g. "IIT Kharagpur". May be "". */
  place,
  /** "Name, Place" — letterheads, report cards, sign-in. */
  fullName: place && !name.toLowerCase().includes(place.toLowerCase()) ? `${name}, ${place}` : name, // "College, Udaipur" already says where it is
  /** Compact label for the browser title bar. */
  shortName: pick(process.env.NEXT_PUBLIC_SCHOOL_SHORT_NAME, "CampusTwin"),
  /** Shown when the logo file is missing. */
  monogram: pick(process.env.NEXT_PUBLIC_SCHOOL_MONOGRAM, "CT").slice(0, 2).toUpperCase(),
  /** Emblem/logo served from public/. */
  logo: (process.env.NEXT_PUBLIC_SCHOOL_LOGO ?? "").trim(),
  /** Sign-in page hero photograph, served from public/. Unused while a film plays. */
  loginImage: pick(process.env.NEXT_PUBLIC_SCHOOL_LOGIN_IMAGE, ""),
  /** YouTube id of the silent looping film on the sign-in page's left panel. */
  loginVideoId: (process.env.NEXT_PUBLIC_SCHOOL_LOGIN_VIDEO_ID ?? "").trim(),
} as const;
