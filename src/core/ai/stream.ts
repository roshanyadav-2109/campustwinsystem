import "server-only";
import { auth, base, why, type AiKey } from "./ask";
/* eslint-disable @typescript-eslint/no-explicit-any */
// The same question to any AI company, but the answer comes in bits as it is written, so a call can start speaking at the first sentence (1176).
export type Streamed = { ok: boolean; text: string; error?: string; tokensIn: number; tokensOut: number };
const MAX_OUT = 4000, n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.round(v) : 0);

export async function streamAi(k: AiKey, q: { system: string; user: string; /** a picture to look at, jpg in base64 */ jpg?: string; signal: AbortSignal }, bit: (t: string) => void): Promise<Streamed> {
  const max = q.jpg ? 8000 : MAX_OUT;
  let text = "", tin = 0, tout = 0, stop = "", error = "";
  const end = (): Streamed => ({ ok: !error && !!text, text, error: error || (text ? undefined : "The answer could not be read"), tokensIn: tin || (text ? Math.ceil((q.system.length + q.user.length) / 4) : 0), tokensOut: tout || Math.ceil(text.length / 4) });
  const url = k.kind === "gemini" ? `${base(k)}/models/${encodeURIComponent(k.model ?? "")}:streamGenerateContent?alt=sse` : k.kind === "claude" ? `${base(k)}/messages` : `${base(k)}/chat/completions`;
  if (k.kind === "bolna") { error = "This key is for calls, not for questions"; return end(); }
  const body = k.kind === "gemini" ? { systemInstruction: { parts: [{ text: q.system }] }, contents: [{ role: "user", parts: [...(q.jpg ? [{ inlineData: { mimeType: "image/jpeg", data: q.jpg } }] : []), { text: q.user }] }], generationConfig: { responseMimeType: "application/json", maxOutputTokens: max } }
    : k.kind === "claude" ? { model: k.model, max_tokens: max, stream: true, system: q.system, messages: [{ role: "user", content: q.jpg ? [{ type: "image", source: { type: "base64", media_type: "image/jpeg", data: q.jpg } }, { type: "text", text: q.user }] : q.user }] }
    : { model: k.model, stream: true, stream_options: { include_usage: true }, messages: [{ role: "system", content: q.system }, { role: "user", content: q.jpg ? [{ type: "image_url", image_url: { url: `data:image/jpeg;base64,${q.jpg}` } }, { type: "text", text: q.user }] : q.user }], ...(k.kind === "openai" ? { max_completion_tokens: max, response_format: { type: "json_object" } } : { max_tokens: max }) };
  const got = (t: unknown) => { if (typeof t === "string" && t) { text += t; bit(t); } };
  const event = (j: any) => {
    if (j.error) { error = why(500, j, k.secret); return; }
    if (k.kind === "gemini") {
      const c = j.candidates?.[0]; for (const p of c?.content?.parts ?? []) if (!p.thought) got(p.text);
      if (c?.finishReason) stop = c.finishReason; tin = n(j.usageMetadata?.promptTokenCount) || tin; tout = n(j.usageMetadata?.candidatesTokenCount) + n(j.usageMetadata?.thoughtsTokenCount) || tout;
    } else if (k.kind === "claude") {
      if (j.type === "content_block_delta" && j.delta?.type === "text_delta") got(j.delta.text);
      if (j.type === "message_start") { const u = j.message?.usage; tin = n(u?.input_tokens) + n(u?.cache_creation_input_tokens) + n(u?.cache_read_input_tokens); }
      if (j.type === "message_delta") { stop = j.delta?.stop_reason ?? stop; tout = n(j.usage?.output_tokens) || tout; }
    } else { const c = j.choices?.[0]; got(c?.delta?.content); if (c?.finish_reason) stop = c.finish_reason; tin = n(j.usage?.prompt_tokens) || tin; tout = n(j.usage?.completion_tokens) || tout; }
  };
  try {
    // never follow a redirect: the key must not travel to another address
    const r = await fetch(url, { method: "POST", redirect: "manual", signal: q.signal, headers: { ...auth(k), "content-type": "application/json" }, body: JSON.stringify(body) });
    if (!r.ok || !r.body) { error = why(r.status, await r.json().catch(() => null), k.secret); return end(); }
    const rd = r.body.getReader(), dec = new TextDecoder(); let s = "";
    for (;;) {
      const { done, value } = await rd.read(); s += done ? "\n" : dec.decode(value, { stream: true });
      for (let i = s.indexOf("\n"); i >= 0; i = s.indexOf("\n")) { const l = s.slice(0, i).trim(); s = s.slice(i + 1); if (l.startsWith("data:") && l !== "data: [DONE]") { let j; try { j = JSON.parse(l.slice(5)); } catch { continue; } event(j); } }
      if (done) break;
    }
  } catch (e) { error = (e as Error)?.name === "TimeoutError" ? "It took too long to answer" : "The line to the AI company dropped"; }
  if (!error && /length|MAX_TOKENS|max_tokens/.test(stop)) error = "The answer was cut short";
  if (!error && /content_filter|refusal|SAFETY|PROHIBITED|BLOCKLIST/.test(stop)) error = "The AI did not want to answer this";
  return end();
}
