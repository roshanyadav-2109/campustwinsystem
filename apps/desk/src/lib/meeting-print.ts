import "server-only";

// Printable pages on the institution's letterhead (print to PDF from the browser, as for the case file).
export const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string));

export type Letterhead = { name: string; address: string | null; phone: string | null; logo: string | null };

export function printPage(title: string, head: Letterhead, body: string): Response {
  const logo = head.logo && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(head.logo) ? `<img src="${head.logo}" alt="">` : "";
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)}</title>
<style>body{font:14px/1.5 system-ui,sans-serif;max-width:820px;margin:24px auto;padding:0 16px;color:#111}header{display:flex;gap:14px;align-items:center;border-bottom:2px solid #111;padding-bottom:10px}
header img{height:56px;width:auto}header b{font-size:20px;display:block}h1{font-size:18px;margin:18px 0 6px}h2{font-size:15px;margin:20px 0 4px}table{width:100%;border-collapse:collapse;margin-top:6px}
td,th{border:1px solid #bbb;padding:4px 8px;text-align:left;vertical-align:top}.m{color:#555;font-size:12px}p.t{white-space:pre-line;margin:4px 0}.sign{margin-top:56px}
h2,tr{break-inside:avoid}@media print{.no{display:none}body{margin:0 auto}}</style></head><body>
<header>${logo}<div><b>${esc(head.name)}</b><span class="m">${esc([head.address, head.phone].filter(Boolean).join(", "))}</span></div></header>
${body}
<p class="no"><a href="javascript:print()">Print or save as PDF</a></p></body></html>`;
  return new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex" } });
}
