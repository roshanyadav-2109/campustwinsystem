import { closedPages } from "@/core/routes";

// Pages our console has switched off for the institution (1181) are gone from the menu and refuse to open (src/lib/access.tsx). This takes
// away what still leads to them inside other pages, for every role on computer and phone: buttons, links, rows, and whole blocks whose title
// opens such a page. Appearance only: the page itself is what refuses.
export function ClosedLinks({ modules }: { modules?: Record<string, boolean> }) {
  const pages = closedPages(modules).filter((p) => /^=?\/[\w/-]+$/.test(p));
  if (!pages.length) return null;
  const a = `a:is(${pages.flatMap((p) => {
    const h = p.replace("=", "");
    return [`[href="${h}"]`, `[href^="${h}?"]`, `[href^="${h}#"]`, ...(p === h ? [`[href^="${h}/"]`] : [])];
  }).join(",")})`;
  return <style>{`main :is(${a}, li:has(> ${a}), section:has(> .ct-card-head h2 > ${a}), section:has(> header > ${a})) { display: none !important; }`}</style>;
}
