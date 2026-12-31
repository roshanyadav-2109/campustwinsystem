// Pages switched off for this institution in our company console (1181). "/x" = the page and everything under it, "=/x" = that page
// only, "/x/#" = one record opened from it (a number or an id), "*" = the whole product. The same file in every product.
const ID = /^(\d+|[0-9a-f]{8}-[0-9a-f-]{27})$/i;
export function isClosed(closed: string[] | undefined, href: string): boolean {
  const path = href.split(/[?#]/)[0].replace(/\/$/, "") || "/";
  return !!closed?.some((c) => {
    if (c === "*") return true;
    if (c.startsWith("=")) return path === c.slice(1);
    if (c.endsWith("/#")) { const base = c.slice(0, -1); return path.startsWith(base) && ID.test(path.slice(base.length).split("/")[0]); }
    return path === c || path.startsWith(c + "/");
  });
}
