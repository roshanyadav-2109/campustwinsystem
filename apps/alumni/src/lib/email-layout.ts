// Eternity house style for every email an Eternity product sends (Desk, Alumni, HR and Finance
// import this same module when their sending is turned on). Pure functions, no dependencies, safe to
// run in a Worker or in a test. The institution's name, logo and colour lead the message; the
// "Powered by Eternity" footer band is fixed and cannot be removed by an institution.
//
// Structure, always in this order: institution header, reference block (reference, status pill,
// expected date), heading, message body, optional status timeline, primary button, notice line,
// footer band. Table based, 600 px, responsive, dark-mode safe (colour-scheme + media query),
// real-text buttons, no remote images required.

export const ETERNITY_URL = "https://eternity.campustwin.org";

export function esc(s: unknown): string {
  return String(s ?? "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

// Only plain http(s) links are ever placed in an href.
export function safeUrl(u: unknown): string | null {
  if (typeof u !== "string") return null;
  try {
    const x = new URL(u.trim());
    return x.protocol === "https:" || x.protocol === "http:" ? x.toString() : null;
  } catch { return null; }
}

// Colour must be a plain #rrggbb; anything else falls back to the Eternity ink colour.
export function safeColor(c: unknown, fallback = "#1f3a5f"): string {
  return typeof c === "string" && /^#[0-9a-fA-F]{6}$/.test(c.trim()) ? c.trim() : fallback;
}

// Readable text colour (white or near-black) on a background, for the header and button (4.5:1 target).
export function onColor(bg: string): string {
  const n = parseInt(bg.slice(1), 16);
  const lin = (v: number) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
  const L = 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
  return L > 0.4 ? "#111827" : "#ffffff";
}

export type TimelineStep = { label: string; state: "done" | "current" | "todo" };

export type EmailInput = {
  institution: { name: string; logoUrl?: string | null; color?: string | null; address?: string | null; supportEmail?: string | null };
  preheader?: string;
  heading: string;
  // Paragraphs of plain text. Escaped; a line starting "> " is shown as a quoted block.
  paragraphs: string[];
  reference?: { ref: string; statusLabel?: string | null; expectedBy?: string | null; subjectLine?: string | null };
  timeline?: TimelineStep[];
  button?: { label: string; url: string } | null;
  secondaryLink?: { label: string; url: string } | null;
  // Extra line under the button, e.g. confidentiality wording.
  notice?: string | null;
  privacyUrl?: string | null;
  // "Reply to this email to add to your request" line.
  replyHint?: boolean;
  dontForward?: boolean;
};

export const TIMELINE_DEFAULT = ["Received", "Assigned", "In progress", "Resolved"];

// Map a ticket status to the four tracker steps.
export function timelineFor(status: string, labels = TIMELINE_DEFAULT): TimelineStep[] {
  const idx = status === "open" ? 0 : status === "assigned" ? 1 : status === "in_progress" || status === "waiting" || status === "waiting_on_requester" || status === "on_hold" ? 2 : 3;
  return labels.map((label, i) => ({ label, state: i < idx ? "done" : i === idx ? (idx === 3 ? "done" : "current") : "todo" }));
}

const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

export function renderEmail(i: EmailInput): { html: string; text: string } {
  const color = safeColor(i.institution.color);
  const ink = onColor(color);
  const logo = safeUrl(i.institution.logoUrl);
  const name = esc(i.institution.name);
  const btnUrl = i.button ? safeUrl(i.button.url) : null;
  const secUrl = i.secondaryLink ? safeUrl(i.secondaryLink.url) : null;
  const privacy = safeUrl(i.privacyUrl);

  const paras = i.paragraphs.filter((p) => p.trim() !== "").map((p) => {
    const quoted = p.split("\n").every((l) => l.startsWith("> "));
    if (quoted) {
      const q = esc(p.split("\n").map((l) => l.slice(2)).join("\n")).replace(/\n/g, "<br>");
      return `<div class="e-quote" style="margin:0 0 16px;padding:10px 14px;border-left:3px solid ${color};background:#f3f4f6;color:#1f2937;font-size:15px;line-height:1.55">${q}</div>`;
    }
    return `<p class="e-text" style="margin:0 0 16px;font-size:16px;line-height:1.6;color:#1f2937">${esc(p).replace(/\n/g, "<br>")}</p>`;
  }).join("");

  const refBlock = i.reference ? `
<tr><td class="e-pad" style="padding:20px 28px 0">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" class="e-card" style="border:1px solid #e5e7eb;border-radius:8px;background:#f9fafb">
    <tr><td style="padding:14px 16px">
      <div class="e-muted" style="font-size:12px;line-height:1.4;color:#4b5563">Your request</div>
      <div class="e-ref" style="font-size:20px;line-height:1.3;font-weight:700;color:#111827;letter-spacing:.02em">${esc(i.reference.ref)}</div>
      ${i.reference.subjectLine ? `<div class="e-muted" style="font-size:14px;line-height:1.5;color:#374151;margin-top:2px">${esc(i.reference.subjectLine)}</div>` : ""}
      <table role="presentation" cellpadding="0" cellspacing="0" style="margin-top:10px"><tr>
        ${i.reference.statusLabel ? `<td style="padding-right:12px"><span class="e-pill" style="display:inline-block;padding:3px 10px;border-radius:999px;background:${color};color:${ink};font-size:12px;font-weight:600;line-height:1.5">${esc(i.reference.statusLabel)}</span></td>` : ""}
        ${i.reference.expectedBy ? `<td class="e-muted" style="font-size:13px;line-height:1.5;color:#374151">Expected response by <strong>${esc(i.reference.expectedBy)}</strong></td>` : ""}
      </tr></table>
    </td></tr>
  </table>
</td></tr>` : "";

  const tl = i.timeline && i.timeline.length ? `
<tr><td class="e-pad" style="padding:4px 28px 8px">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
  ${i.timeline.map((s) => {
    const dot = s.state === "todo" ? "#d1d5db" : color;
    const sym = s.state === "done" ? "&#10003;" : s.state === "current" ? "&#9679;" : "&nbsp;";
    const fg = s.state === "todo" ? "#374151" : ink;
    return `<td align="center" valign="top" style="padding:0 2px;font-size:12px;line-height:1.4;color:${s.state === "todo" ? "#4b5563" : "#111827"}">
      <div style="width:24px;height:24px;line-height:24px;border-radius:12px;background:${dot};color:${fg};font-size:13px;margin:0 auto 4px;text-align:center">${sym}</div>${esc(s.label)}<span style="position:absolute;left:-9999px"> ${s.state === "done" ? "(done)" : s.state === "current" ? "(now)" : "(next)"}</span></td>`;
  }).join("")}
  </tr></table>
</td></tr>` : "";

  const btn = i.button && btnUrl ? `
<tr><td class="e-pad" style="padding:8px 28px 4px">
  <table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="border-radius:6px;background:${color}">
    <a href="${esc(btnUrl)}" class="e-btn" style="display:inline-block;padding:12px 24px;font-size:16px;font-weight:600;color:${ink};text-decoration:none;border-radius:6px;background:${color}">${esc(i.button.label)}</a>
  </td></tr></table>
  ${i.secondaryLink && secUrl ? `<p style="margin:12px 0 0;font-size:14px"><a href="${esc(secUrl)}" style="color:${color === "#ffffff" ? "#1f3a5f" : color}">${esc(i.secondaryLink.label)}</a></p>` : ""}
</td></tr>` : "";

  const notice = i.notice ? `<tr><td class="e-pad" style="padding:12px 28px 0"><p class="e-muted" style="margin:0;font-size:13px;line-height:1.5;color:#374151">${esc(i.notice).replace(/\n/g, "<br>")}</p></td></tr>` : "";

  const header = `
<tr><td style="padding:20px 28px;background:${color}" class="e-head">
  <table role="presentation" cellpadding="0" cellspacing="0"><tr>
    ${logo ? `<td style="padding-right:12px"><img src="${esc(logo)}" alt="${name} logo" height="40" style="display:block;height:40px;width:auto;border:0"></td>` : ""}
    <td style="font-size:20px;line-height:1.3;font-weight:700;color:${ink}">${name}</td>
  </tr></table>
</td></tr>`;

  const hints: string[] = [];
  if (i.replyHint) hints.push("Reply to this email to add to your request.");
  if (i.dontForward) hints.push("Please do not forward this email: the link in it gives access to your request.");
  const addr = i.institution.address ? esc(i.institution.address).replace(/\n/g, ", ") : "";
  const footer = `
<tr><td style="padding:20px 28px;background:#f3f4f6" class="e-foot">
  ${hints.length ? `<p class="e-muted" style="margin:0 0 8px;font-size:12px;line-height:1.5;color:#374151">${hints.map(esc).join(" ")}</p>` : ""}
  ${addr ? `<p class="e-muted" style="margin:0 0 8px;font-size:12px;line-height:1.5;color:#374151">${name}${addr ? ", " + addr : ""}${i.institution.supportEmail ? ` &middot; ${esc(i.institution.supportEmail)}` : ""}</p>` : ""}
  ${privacy ? `<p style="margin:0 0 8px;font-size:12px;line-height:1.5"><a href="${esc(privacy)}" style="color:#1f3a5f">Privacy</a></p>` : ""}
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid #d1d5db;margin-top:8px"><tr><td style="padding-top:12px;font-size:12px;line-height:1.5;color:#374151" class="e-muted">
    <span style="font-weight:800;letter-spacing:.06em;color:#111827" class="e-word">ETERNITY</span> &nbsp;Powered by <a href="${ETERNITY_URL}" style="color:#1f3a5f;font-weight:600">Eternity Alumni</a> &middot; eternity.campustwin.org
  </td></tr></table>
</td></tr>`;

  const pre = i.preheader ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">${esc(i.preheader)}</div>` : "";

  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark">
<title>${esc(i.heading)}</title>
<style>
@media (max-width:620px){.e-wrap{width:100%!important}.e-pad{padding-left:18px!important;padding-right:18px!important}}
@media (prefers-color-scheme:dark){
 body,.e-bg{background:#0b0f14!important}
 .e-wrap{background:#161b22!important}
 .e-text,.e-ref,.e-h{color:#e5e7eb!important}
 .e-muted{color:#c3cad4!important}
 .e-card{background:#1c232c!important;border-color:#30363d!important}
 .e-quote{background:#1c232c!important;color:#e5e7eb!important}
 .e-foot{background:#10151b!important}
 .e-foot a,.e-word{color:#e5e7eb!important}
}
</style></head>
<body class="e-bg" style="margin:0;padding:0;background:#eef0f3;font-family:${FONT}">
${pre}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" class="e-bg" style="background:#eef0f3"><tr><td align="center" style="padding:24px 8px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" class="e-wrap" style="width:600px;max-width:100%;background:#ffffff;border-radius:10px;overflow:hidden;font-family:${FONT}">
${header}
${refBlock}
<tr><td class="e-pad" style="padding:22px 28px 0"><h1 class="e-h" style="margin:0 0 14px;font-size:22px;line-height:1.3;color:#111827">${esc(i.heading)}</h1>${paras}</td></tr>
${tl}
${btn}
${notice}
<tr><td style="height:24px;line-height:24px">&nbsp;</td></tr>
${footer}
</table></td></tr></table></body></html>`;

  // Plain text mirrors the same order.
  const t: string[] = [];
  t.push(i.institution.name, "=".repeat(Math.min(60, i.institution.name.length)), "");
  if (i.reference) {
    t.push(`Your request ${i.reference.ref}`);
    if (i.reference.subjectLine) t.push(i.reference.subjectLine);
    if (i.reference.statusLabel) t.push(`Status: ${i.reference.statusLabel}`);
    if (i.reference.expectedBy) t.push(`Expected response by: ${i.reference.expectedBy}`);
    t.push("");
  }
  t.push(i.heading, "");
  for (const p of i.paragraphs) if (p.trim()) t.push(p, "");
  if (i.timeline?.length) t.push("Progress: " + i.timeline.map((s) => `${s.label}${s.state === "done" ? " (done)" : s.state === "current" ? " (now)" : ""}`).join(" > "), "");
  if (i.button && btnUrl) t.push(`${i.button.label}: ${btnUrl}`, "");
  if (i.secondaryLink && secUrl) t.push(`${i.secondaryLink.label}: ${secUrl}`, "");
  if (i.notice) t.push(i.notice, "");
  t.push("--");
  if (hints.length) t.push(hints.join(" "));
  if (i.institution.address) t.push(`${i.institution.name}, ${i.institution.address.replace(/\n/g, ", ")}${i.institution.supportEmail ? " | " + i.institution.supportEmail : ""}`);
  if (privacy) t.push(`Privacy: ${privacy}`);
  t.push(`ETERNITY - Powered by Eternity Alumni | eternity.campustwin.org`);
  return { html, text: t.join("\n") };
}
