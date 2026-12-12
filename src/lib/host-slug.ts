// The institution a website address belongs to: "greenfield" for
// greenfield.campustwin.org (or a campus under a university host). Null for
// the apex, localhost and other hosts. Safe in the browser and on the server.
import { knownHost } from "@/core/custom-hosts";

const BASE = process.env.NEXT_PUBLIC_BASE_DOMAIN || "campustwin.org";
/** Added to every one-label address in the demo environment ("-sbx": finance-sbx, <slug>-sbx); empty on live. */
export const HOST_SUFFIX = process.env.NEXT_PUBLIC_HOST_SUFFIX || "";

export function slugFromHost(host: string | null | undefined): string | null {
  if (!host) return null;
  const h = host.split(":")[0].toLowerCase();
  if (h === "localhost" || /^[0-9.]+$/.test(h)) return null;
  if (!h.endsWith("." + BASE)) {
    // an institution's own address (erp.youruni.ac.in, migration 0901): on the server the Worker entry has looked it up
    // already (src/core/custom-hosts.ts); in the browser the slug comes in a cookie set on that address
    const known = knownHost(h);
    if (known) return known.product === "campustwin" ? known.slug : null;
    if (typeof document !== "undefined" && h !== "localhost") {
      const c = /(?:^|;\s*)ct_slug=([a-z0-9-]+)/.exec(document.cookie)?.[1];
      if (c) return c;
    }
    // a stand-alone copy (e.g. a demo address outside the base domain) can be pinned to one institution
    return process.env.NEXT_PUBLIC_FIXED_SLUG || null;
  }
  const sub = h.slice(0, -(("." + BASE).length));
  if (!sub || sub === "www") return null;
  const label = sub.split(".").pop() || null;
  // The demo environment (NEXT_PUBLIC_HOST_SUFFIX "-sbx"): qa-vps-jaipur-sbx.campustwin.org is the institution "qa-vps-jaipur",
  // console-sbx the console. Live builds have no suffix, so nothing changes there.
  if (label && HOST_SUFFIX && label.endsWith(HOST_SUFFIX) && label.length > HOST_SUFFIX.length) return label.slice(0, -HOST_SUFFIX.length);
  return label;
}

/** The header every database call carries, so the database acts as the
 *  person's membership at this institution (see migration 0078). */
export const INSTITUTION_HEADER = "x-campustwin-school";
export const institutionHeaders = (host: string | null | undefined): Record<string, string> => {
  const slug = slugFromHost(host);
  return slug && slug !== "console" ? { [INSTITUTION_HEADER]: slug } : {};
};
