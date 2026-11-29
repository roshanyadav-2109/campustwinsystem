// A small stand-alone page for people who open a Drive invite: they are not signed in to CampusTwin.
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export function invitePage(title: string, body: string, action?: { href: string; label: string }, status = 200): Response {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>${esc(title)}</title>
<style>body{margin:0;font:15px/1.55 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#f6f7f9;color:#1b1f24}
main{max-width:460px;margin:12vh auto;padding:28px;background:#fff;border:1px solid #e3e6ea;border-radius:8px}
h1{font-size:20px;margin:0 0 10px}p{margin:0 0 12px;color:#3d434b}
a.b{display:inline-block;margin-top:6px;padding:10px 16px;background:#0F6CBD;color:#fff;border-radius:6px;text-decoration:none;font-weight:600}
small{display:block;margin-top:18px;color:#6b727b}</style></head>
<body><main><h1>${esc(title)}</h1>${body.split("\n").map((p) => `<p>${esc(p)}</p>`).join("")}
${action ? `<a class="b" href="${esc(action.href)}" rel="nofollow">${esc(action.label)}</a>` : ""}
<small>CampusTwin</small></main></body></html>`;
  return new Response(html, { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
}
