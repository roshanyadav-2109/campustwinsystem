// Pages our console has switched off here (1181) are gone from the menu and refuse to open (src/lib/features.ts). This takes away what
// still leads to them inside other pages: links, buttons, blocks and rows. What is left in
// the row takes the free width. Appearance only. The same file in every product.
export function ClosedLinks({ closed }: { closed: string[] }) {
  const pages = closed.filter((p) => /^=?\/[\w/-]+$/.test(p));
  if (!pages.length) return null;
  const a = `a:is(${pages.flatMap((p) => {
    const h = p.replace("=", "");
    return [`[href="${h}"]`, `[href^="${h}?"]`, `[href^="${h}#"]`, ...(p === h ? [`[href^="${h}/"]`] : [])];
  }).join(",")})`;
  return <style>{`main :is(${a}, li:has(> ${a})) { display: none !important; } main .grid:has(> ${a}) { grid-template-columns: repeat(auto-fit, minmax(min(150px, 100%), 1fr)) !important; }`}</style>;
}
