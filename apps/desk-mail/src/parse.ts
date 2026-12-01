import PostalMime from "postal-mime";

export type Limits = { maxAttachments: number; maxAttachmentBytes: number; maxTextBytes: number };

export type ParsedAttachment = { name: string; mime: string; size: number; inline: boolean; content: ArrayBuffer };

export type ParsedMail = {
  messageId: string | null;
  inReplyTo: string | null;
  references: string[];
  from: { address: string; name: string };
  subject: string;
  text: string;          // full text, capped
  textTrimmed: string;   // quoted history and signature removed (conservative)
  hadHtml: boolean;
  attachments: ParsedAttachment[];
  droppedAttachments: string[]; // human notes, e.g. "big.zip (too large)"
  headers: {
    autoSubmitted: string | null; precedence: string | null; xAutoreply: string | null; returnPath: string | null;
    listId: string | null; spamScore: number | null; spamFlag: string | null; authResults: string | null;
  };
  auth: { spf: string; dkim: string; dmarc: string };
};

const BLOCKED_EXT = /.(exe|bat|cmd|com|scr|msi|msp|js|jse|vbs|vbe|wsf|wsh|ps1|psm1|jar|dll|lnk|reg|hta|cpl|iso|apk)$/i;

const cleanId = (s: string | null | undefined) => (s ? s.trim().replace(/^<|>$/g, "").slice(0, 300) || null : null);

export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|tr|h[1-6]|blockquote)>/gi, "\n")
    .replace(/<li[^>]*>/gi, "- ")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&")
    .replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

// Conservative: cut at the first clear marker, but never leave an empty message.
export function trimQuoted(text: string): string {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  let cut = lines.length;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i].trim();
    const joined = (l + " " + (lines[i + 1] ?? "").trim()).trim();
    if (/^On .{5,200}wrote:$/i.test(l) || (/^On /i.test(l) && !/wrote:$/i.test(l) && /^On .{5,250}wrote:$/i.test(joined))) { cut = i; break; }
    if (/^-{2,}\s*(Original Message|Forwarded message)\s*-{2,}$/i.test(l)) { cut = i; break; }
    if (/^_{20,}$/.test(l) && /^From:/i.test((lines[i + 1] ?? "").trim())) { cut = i; break; }
    if (/^From:\s.+/i.test(l) && /^(Sent|Date):\s/i.test((lines[i + 1] ?? "").trim())) { cut = i; break; }
    if (/^-- ?$/.test(lines[i])) { cut = i; break; }
    if (/^Sent from my (iPhone|iPad|Android|Galaxy|mobile)/i.test(l) || /^Get Outlook for /i.test(l)) { cut = i; break; }
  }
  let end = cut;
  while (end > 0 && (lines[end - 1].trim() === "" || lines[end - 1].startsWith(">"))) end--;
  const kept = lines.slice(0, end).join("\n").trim();
  return kept.length >= 2 ? kept : text.trim();
}

export function authResults(h: string | null): { spf: string; dkim: string; dmarc: string } {
  const pick = (k: string) => {
    const m = new RegExp(`\\b${k}=([a-z]+)`, "i").exec(h ?? "");
    return m ? m[1].toLowerCase() : "none";
  };
  return { spf: pick("spf"), dkim: pick("dkim"), dmarc: pick("dmarc") };
}

export function safeName(n: string, i: number): string {
  const base = (n || `file-${i + 1}`).replace(/[^A-Za-z0-9._-]+/g, "_").replace(/^[._]+/, "").slice(0, 80);
  return base || `file-${i + 1}`;
}

const header = (hs: { key: string; value: string }[], k: string) => hs.find((h) => h.key === k)?.value ?? null;

export async function parseMail(raw: ArrayBuffer | Uint8Array, lim: Limits): Promise<ParsedMail> {
  const m = await PostalMime.parse(raw, { attachmentEncoding: "arraybuffer", maxNestingDepth: 20, maxHeadersSize: 256 * 1024 });
  const hs = m.headers as { key: string; value: string }[];
  const ar = header(hs, "authentication-results");
  const capText = (s: string) => {
    const b = new TextEncoder().encode(s);
    return b.length <= lim.maxTextBytes ? s : new TextDecoder().decode(b.slice(0, lim.maxTextBytes)).replace(/�$/, "") + "\n[message shortened]";
  };
  const rawText = m.text && m.text.trim() ? m.text : m.html ? htmlToText(m.html) : "";
  const text = capText(rawText.replace(/\r\n/g, "\n").trim());
  const kept: ParsedAttachment[] = [];
  const dropped: string[] = [];
  (m.attachments ?? []).forEach((a, i) => {
    const content = a.content as ArrayBuffer;
    const name = safeName(a.filename ?? "", i);
    if (BLOCKED_EXT.test(name)) dropped.push(`${name} (file type not accepted)`);
    else if (kept.length >= lim.maxAttachments) dropped.push(`${name} (more than ${lim.maxAttachments} files)`);
    else if (content.byteLength > lim.maxAttachmentBytes) dropped.push(`${name} (larger than ${Math.round(lim.maxAttachmentBytes / 1048576)} MB)`);
    else kept.push({ name, mime: (a.mimeType || "application/octet-stream").toLowerCase().slice(0, 100), size: content.byteLength, inline: a.disposition === "inline", content });
  });
  const score = Number.parseFloat(header(hs, "x-spam-score") ?? "");
  return {
    messageId: cleanId(m.messageId),
    inReplyTo: cleanId(m.inReplyTo),
    references: (m.references ?? "").split(/\s+/).map((x) => cleanId(x)).filter((x): x is string => !!x).slice(-20),
    from: { address: (m.from?.address ?? "").toLowerCase().slice(0, 254), name: (m.from?.name ?? "").slice(0, 150) },
    subject: (m.subject ?? "").replace(/[\r\n]+/g, " ").trim().slice(0, 300),
    text,
    textTrimmed: trimQuoted(text),
    hadHtml: !!m.html,
    attachments: kept,
    droppedAttachments: dropped,
    headers: {
      autoSubmitted: header(hs, "auto-submitted"), precedence: header(hs, "precedence"), xAutoreply: header(hs, "x-autoreply") ?? header(hs, "x-autorespond"),
      returnPath: header(hs, "return-path"), listId: header(hs, "list-id"),
      spamScore: Number.isFinite(score) ? score : null, spamFlag: header(hs, "x-spam-flag") ?? header(hs, "x-cf-spam"), authResults: ar ? ar.slice(0, 500) : null,
    },
    auth: authResults(ar),
  };
}
