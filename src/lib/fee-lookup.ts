import "server-only";

// Fee lookup (owner rule, 13 Dec 2026): the Gemini key GEMINI_API_KEY is used ONLY here, to find an institution's published
// average yearly fee per student, with Google Search grounding. Nothing else may import this or read that key. It runs on the
// server only, and only when a CSM presses the button (or once on a brand new demo request). The answer is a suggestion:
// a CSM confirms or edits it before any quote uses it (sales.fee_lookup, migration 1000).
export const FEE_MODEL = "gemini-3.5-flash";

export type FeeSuggestion = {
  value: number | null; confidence: "low" | "medium" | "high" | null; detail: Record<string, unknown> | null;
  sources: { title?: string; url: string }[]; model: string; tokens_in: number | null; tokens_out: number | null; error?: string;
};

export const feeLookupAvailable = () => !!process.env.GEMINI_API_KEY;

function prompt(name: string, type: string, city: string | null, state: string | null) {
  const where = [city, state].filter(Boolean).join(", ");
  const rule = type === "school"
    ? "This is a SCHOOL. Find the published yearly fee (tuition plus compulsory fees) for each class band (for example nursery to class 5, class 6 to 8, class 9 to 12). The average yearly fee per student is the plain average of the band fees."
    : "This is a " + type.toUpperCase() + ". Find the published total programme fee of its main undergraduate programmes (for example the 4-year B.Tech fee) and divide each by the number of years to get a yearly fee. The average yearly fee per student is the average of those yearly fees (tuition and compulsory fees, not hostel or transport).";
  return `Find the published fees of this Indian educational institution using web search.
Institution: ${name}${where ? `\nLocation: ${where}` : ""}
${rule}
Use only fees published on the institution's own website, its admission brochure, or an official regulator or admission-authority page. If the fee is not published, say so and give value null. Do not guess. Amounts are in Indian rupees per student per year.
Reply with ONLY one JSON object, no other text:
{"value": <number or null>, "confidence": "low"|"medium"|"high", "basis": "<one sentence: what was averaged>", "items": [{"label": "<programme or class band>", "total_fee": <number or null>, "years": <number or null>, "yearly_fee": <number>}], "fee_year": "<academic year the fees are for, or null>", "sources": [{"title": "<page title>", "url": "<page url>"}], "notes": "<anything a salesperson must know, or empty>"}`;
}

function parseJson(text: string): Record<string, unknown> | null {
  const t = text.replace(/```json|```/g, "").trim();
  const a = t.indexOf("{"), b = t.lastIndexOf("}");
  if (a < 0 || b <= a) return null;
  try { return JSON.parse(t.slice(a, b + 1)) as Record<string, unknown>; } catch { return null; }
}

export async function lookupAverageFee(name: string, type: string, city: string | null, state: string | null): Promise<FeeSuggestion> {
  const key = process.env.GEMINI_API_KEY;
  const fail = (error: string): FeeSuggestion => ({ value: null, confidence: null, detail: null, sources: [], model: FEE_MODEL, tokens_in: null, tokens_out: null, error });
  if (!key) return fail("The fee lookup is not switched on here. Type the fee in by hand.");
  try {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${FEE_MODEL}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt(name.slice(0, 160), type, city?.slice(0, 80) ?? null, state?.slice(0, 80) ?? null) }] }],
        tools: [{ google_search: {} }],
        generationConfig: { temperature: 0 },
      }),
      signal: AbortSignal.timeout(45_000),
    });
    if (res.status === 429) return fail("The search service's quota is used up (or not switched on for this key). Type the fee in by hand.");
    if (!res.ok) return fail(`The search service answered ${res.status}. Try again later, or type the fee in by hand.`);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const j = (await res.json()) as any;
    const cand = j?.candidates?.[0];
    const text: string = (cand?.content?.parts ?? []).map((p: { text?: string }) => p.text ?? "").join("");
    const out = parseJson(text);
    const usage = { tokens_in: j?.usageMetadata?.promptTokenCount ?? null, tokens_out: j?.usageMetadata?.candidatesTokenCount ?? null };
    if (!out) return { ...fail("No usable answer came back. Type the fee in by hand."), ...usage };
    const seen = new Set<string>();
    const sources: { title?: string; url: string }[] = [];
    const add = (url: unknown, title: unknown) => {
      if (typeof url !== "string" || !/^https?:\/\//.test(url) || seen.has(url)) return;
      seen.add(url); sources.push({ url: url.slice(0, 500), title: typeof title === "string" ? title.slice(0, 160) : undefined });
    };
    if (Array.isArray(out.sources)) for (const s of out.sources as { url?: unknown; title?: unknown }[]) add(s?.url, s?.title);
    for (const c of cand?.groundingMetadata?.groundingChunks ?? []) add(c?.web?.uri, c?.web?.title);
    const v = typeof out.value === "number" && isFinite(out.value) && out.value > 0 ? Math.round(out.value) : null;
    const conf = out.confidence === "high" || out.confidence === "medium" || out.confidence === "low" ? out.confidence : "low";
    return {
      value: v, confidence: v == null ? null : conf, model: FEE_MODEL, sources: sources.slice(0, 8), ...usage,
      detail: { basis: out.basis ?? null, items: Array.isArray(out.items) ? (out.items as unknown[]).slice(0, 20) : [], fee_year: out.fee_year ?? null, notes: out.notes ?? null },
      error: v == null ? "The fee is not published (or could not be found). Type it in by hand." : undefined,
    };
  } catch {
    return fail("The search timed out. Try again later, or type the fee in by hand.");
  }
}
