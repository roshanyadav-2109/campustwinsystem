import "server-only";
// One question to any AI company, one answer back as JSON (1173). The key comes from our console for this one call and never reaches a browser.
//   gemini  Google: models/{model}:generateContent        openai  OpenAI: /v1/chat/completions
//   claude  Anthropic: /v1/messages                       other   any company with the same address style as OpenAI: {base_url}/chat/completions
//   bolna   a calling company, see checkBolna (it places the calls; it does not answer questions)
// The same file is kept in src/core/ai/ask.ts of CampusTwin, where our console tests a key.
export type AiKey = { kind: "gemini" | "openai" | "claude" | "other" | "bolna"; base_url: string | null; model: string | null; config?: Record<string, unknown> | null; secret: string };
export type Field = { type: "string"; enum?: string[] } | { type: "integer" } | { type: "array"; items: Schema };
export type Schema = { type: "object"; properties: Record<string, Field>; required: string[]; additionalProperties: false };
export type Ask = { system: string; user: string; schema: Schema; audio?: { mime: string; base64: string }; timeout?: number };
export type Answer = { ok: true; data: Record<string, unknown>; tokensIn: number; tokensOut: number } | { ok: false; error: string; tokensIn: number; tokensOut: number };

const GOOGLE = "https://generativelanguage.googleapis.com/v1beta", OPENAI = "https://api.openai.com/v1", CLAUDE = "https://api.anthropic.com/v1", BOLNA = "https://api.bolna.ai";
const MAX_OUT = 8000;
/* eslint-disable @typescript-eslint/no-explicit-any */
const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.round(v) : 0);

function read(text: string): Record<string, unknown> | null {
  const a = text.indexOf("{"), b = text.lastIndexOf("}");
  if (a < 0 || b <= a) return null;
  try { const o = JSON.parse(text.slice(a, b + 1)); return o && typeof o === "object" && !Array.isArray(o) ? o : null; } catch { return null; }
}
/** What went wrong, in words, without repeating anything the company sent back that could hold the key. */
export function why(status: number, j: any, key: string): string {
  const said = String(j?.error?.message ?? j?.message ?? (typeof j?.error === "string" ? j.error : "")).split(key).join("***").slice(0, 160);
  const head = status === 401 || status === 403 ? "The key was refused" : status === 404 ? "The model or address was not found" : status === 429 ? "The limit or credit of this key is used up"
    : status >= 300 && status < 400 ? "The address sends us somewhere else" : status >= 500 ? "The AI company has a problem now" : "The AI company did not accept the request";
  return said ? `${head}: ${said}` : head;
}
async function call(url: string, headers: Record<string, string>, body: unknown, key: string, timeout: number): Promise<{ j?: any; error?: string }> {
  try {
    // never follow a redirect: the key must not travel to another address
    const res = await fetch(url, { method: body === undefined ? "GET" : "POST", redirect: "manual", signal: AbortSignal.timeout(timeout),
      headers: { ...headers, ...(body === undefined ? {} : { "content-type": "application/json" }) }, body: body === undefined ? undefined : JSON.stringify(body) });
    const j = await res.json().catch(() => null);
    if (!res.ok) return { error: why(res.status, j, key) };
    return j ? { j } : { error: "The answer could not be read" };
  } catch (e) { return { error: (e as Error)?.name === "TimeoutError" ? "It took too long to answer" : "The address could not be reached" }; }
}
export const base = (k: AiKey) => (k.kind === "gemini" ? GOOGLE : k.kind === "openai" ? OPENAI : k.kind === "claude" ? CLAUDE : k.kind === "bolna" ? BOLNA : (k.base_url ?? "").replace(/\/+$/, ""));
export const auth = (k: AiKey): Record<string, string> => (k.kind === "gemini" ? { "x-goog-api-key": k.secret } : k.kind === "claude" ? { "x-api-key": k.secret, "anthropic-version": "2026-10-21" } : { authorization: `Bearer ${k.secret}` });

export async function askAi(k: AiKey, q: Ask): Promise<Answer> {
  const t = q.timeout ?? 40_000, system = `${q.system}\nReply with one JSON object only, in this shape: ${JSON.stringify(q.schema)}`;
  const bad = (error: string, a = 0, b = 0): Answer => ({ ok: false, error, tokensIn: a, tokensOut: b });
  let text = "", tin = 0, tout = 0, stop = "";
  if (k.kind === "gemini") {
    const { j, error } = await call(`${GOOGLE}/models/${encodeURIComponent(k.model ?? "")}:generateContent`, auth(k), {
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: "user", parts: [...(q.audio ? [{ inlineData: { mimeType: q.audio.mime, data: q.audio.base64 } }] : []), { text: q.user }] }],
      generationConfig: { responseMimeType: "application/json", maxOutputTokens: MAX_OUT },
    }, k.secret, t);
    if (error) return bad(error);
    const c = j.candidates?.[0];
    text = (c?.content?.parts ?? []).map((p: any) => (p.thought ? "" : p.text ?? "")).join("");
    tin = n(j.usageMetadata?.promptTokenCount); tout = n(j.usageMetadata?.candidatesTokenCount) + n(j.usageMetadata?.thoughtsTokenCount);
    stop = c?.finishReason === "STOP" ? "" : c?.finishReason === "MAX_TOKENS" ? "cut" : "refused";
  } else if (k.kind === "claude") {
    if (q.audio) return bad("This company cannot listen to calls");
    const { j, error } = await call(`${CLAUDE}/messages`, auth(k), {
      model: k.model, max_tokens: MAX_OUT, system, messages: [{ role: "user", content: q.user }], output_config: { format: { type: "json_schema", schema: q.schema } },
    }, k.secret, t);
    if (error) return bad(error);
    text = (j.content ?? []).map((p: any) => (p.type === "text" ? p.text : "")).join("");
    tin = n(j.usage?.input_tokens) + n(j.usage?.cache_creation_input_tokens) + n(j.usage?.cache_read_input_tokens); tout = n(j.usage?.output_tokens);
    stop = j.stop_reason === "end_turn" ? "" : j.stop_reason === "max_tokens" ? "cut" : "refused";
  } else if (k.kind === "openai" || k.kind === "other") {
    const format = q.audio && /wav/.test(q.audio.mime) ? "wav" : "mp3";
    if (q.audio && !/wav|mp3|mpeg/.test(q.audio.mime)) return bad("This company reads only MP3 and WAV recordings");
    const { j, error } = await call(`${base(k)}/chat/completions`, auth(k), {
      model: k.model,
      messages: [{ role: "system", content: system }, { role: "user", content: q.audio ? [{ type: "input_audio", input_audio: { data: q.audio.base64, format } }, { type: "text", text: q.user }] : q.user }],
      ...(k.kind === "openai" ? { max_completion_tokens: MAX_OUT, ...(q.audio ? {} : { response_format: { type: "json_object" } }) } : { max_tokens: MAX_OUT }),
    }, k.secret, t);
    if (error) return bad(error);
    const c = j.choices?.[0], m = c?.message?.content;
    text = typeof m === "string" ? m : Array.isArray(m) ? m.map((p: any) => p.text ?? "").join("") : "";
    tin = n(j.usage?.prompt_tokens); tout = n(j.usage?.completion_tokens);
    stop = c?.finish_reason === "length" ? "cut" : c?.finish_reason === "content_filter" ? "refused" : "";
  } else return bad("This key is for calls, not for questions");
  if (stop) return bad(stop === "cut" ? "The answer was cut short" : "The AI did not want to answer this", tin, tout);
  const data = read(text);
  if (!data || q.schema.required.some((f) => data[f] === undefined)) return bad("The answer could not be used", tin, tout);
  // some companies do not say how much was used: count it from the length instead (4 letters are about one token)
  return { ok: true, data, tokensIn: tin || Math.ceil((system.length + q.user.length) / 4), tokensOut: tout || Math.ceil(text.length / 4) };
}

/** Proves the key, the model and the address with one tiny question. */
export async function testAi(k: AiKey, maxMinutes: number): Promise<{ ok: boolean; note: string }> {
  if (k.kind === "bolna") {
    const { j, error } = await call(`${BOLNA}/v2/agent/${encodeURIComponent(String(k.config?.agent_id ?? ""))}`, auth(k), undefined, k.secret, 15_000);
    if (error) return { ok: false, note: error };
    const secs = Math.max(0, ...(j.tasks ?? []).map((x: any) => n(x?.task_config?.call_terminate)));
    if (secs > maxMinutes * 60) return { ok: false, note: `Its calls can last ${Math.ceil(secs / 60)} minutes, but the longest call here is ${maxMinutes}. Make the two match` };
    return { ok: true, note: `Works, agent ${String(j.agent_name ?? "").slice(0, 60)}` };
  }
  const a = await askAi(k, { system: "You are being tested.", user: "Set word to: ready", schema: { type: "object", properties: { word: { type: "string" } }, required: ["word"], additionalProperties: false }, timeout: 25_000 });
  return a.ok ? { ok: true, note: "Works" } : { ok: false, note: a.error };
}

/** The models this key may use, so nobody has to know their names. */
export async function listModels(k: AiKey): Promise<{ models: string[]; error?: string }> {
  if (k.kind === "bolna") return { models: [] };
  const { j, error } = await call(`${base(k)}/models${k.kind === "gemini" ? "?pageSize=200" : k.kind === "claude" ? "?limit=100" : ""}`, auth(k), undefined, k.secret, 15_000);
  if (error) return { models: [], error };
  const all: any[] = j.models ?? j.data ?? [];
  const names = all.filter((m) => k.kind !== "gemini" || (m.supportedGenerationMethods ?? []).includes("generateContent")).map((m) => String(m.id ?? m.name ?? "").replace(/^models\//, ""));
  return { models: names.filter((x) => /^[A-Za-z0-9._:/@-]{2,120}$/.test(x)).sort().slice(0, 400) };
}
