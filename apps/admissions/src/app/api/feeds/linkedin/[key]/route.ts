import { NextResponse, type NextRequest } from "next/server";
import { KEY_RE, MAX, answer, feedError, feedKeys, flattenAnswers, hmacHex, ingest, same } from "@/lib/ad-feeds";

export const dynamic = "force-dynamic";

// LinkedIn Lead Gen (1051). LinkedIn checks the address with a challenge (answered with the app's client secret) and signs each
// notification (X-LI-Signature). The form response is read back with the access token; answers LinkedIn does not name (custom questions)
// are kept by their question id, and a lead without a name or contact waits in Lead feed review for the office to finish.
export async function GET(req: NextRequest, { params }: { params: Promise<{ key: string }> }) {
  const key = (await params).key, code = req.nextUrl.searchParams.get("challengeCode") ?? "";
  if (!KEY_RE.test(key) || !/^[A-Za-z0-9-]{8,80}$/.test(code)) return new NextResponse("Not found", { status: 404 });
  const fk = await feedKeys(key);
  if (!fk || fk.kind !== "linkedin_ads" || !fk.secret.client_secret) return new NextResponse("Not found", { status: 404 });
  return NextResponse.json({ challengeCode: code, challengeResponse: hmacHex(fk.secret.client_secret, code) });
}

type Answer = { questionId?: number | string; name?: string; answerDetails?: { textQuestionAnswer?: { answer?: string }; multipleChoiceAnswer?: { options?: (number | string)[] } } };

export async function POST(req: NextRequest, { params }: { params: Promise<{ key: string }> }) {
  const key = (await params).key;
  if (!KEY_RE.test(key)) return NextResponse.json({ error: "Unknown feed" }, { status: 401 });
  const raw = await req.text();
  if (raw.length > MAX) return NextResponse.json({ error: "body too large" }, { status: 413 });
  const fk = await feedKeys(key);
  if (!fk || fk.kind !== "linkedin_ads") return NextResponse.json({ error: "Unknown feed" }, { status: 401 });
  if (!fk.secret.client_secret) return NextResponse.json({ error: "Wrong secret" }, { status: 401 });
  const sig = (req.headers.get("x-li-signature") ?? "").replace(/^hmacsha256=/, "");
  if (!sig || !same(hmacHex(fk.secret.client_secret, raw), sig)) return NextResponse.json({ error: "Wrong secret" }, { status: 401 });
  let b: Record<string, unknown>;
  try { b = JSON.parse(raw); } catch { return NextResponse.json({ error: "body must be JSON" }, { status: 400 }); }
  const urn = String(b.leadGenFormResponse ?? b.leadFormResponse ?? "");
  if (!/^urn:li:(leadGenFormResponse|leadFormResponse):/.test(urn)) return NextResponse.json({ ok: true, ignored: true });
  const out: Record<string, unknown> = { external_id: urn.slice(0, 200), platform: "linkedin", form_id: String(b.leadGenForm ?? "").slice(0, 120) || undefined };
  if (fk.secret.access_token) {
    try {
      const res = await fetch(`https://api.linkedin.com/rest/leadFormResponses/${encodeURIComponent(urn)}`, {
        headers: { Authorization: `Bearer ${fk.secret.access_token}`, "LinkedIn-Version": "202501", "X-Restli-Protocol-Version": "2.0.0" }, signal: AbortSignal.timeout(10000), redirect: "manual",
      });
      const j = (await res.json().catch(() => null)) as { formResponse?: { answers?: Answer[] }; leadMetadata?: { sponsoredLeadMetadata?: { campaign?: string } }; message?: string } | null;
      if (res.ok && j) {
        const pairs = (j.formResponse?.answers ?? []).map((a) => [a.name ?? `question_${a.questionId ?? ""}`, a.answerDetails?.textQuestionAnswer?.answer ?? (a.answerDetails?.multipleChoiceAnswer?.options ?? []).join(", ")] as [string, string]);
        Object.assign(out, flattenAnswers(pairs));
        const camp = j.leadMetadata?.sponsoredLeadMetadata?.campaign;
        if (camp) out.campaign_id = String(camp).slice(0, 120);
      } else await feedError(key, `LinkedIn ${res.status}: ${j?.message ?? "could not read the lead"}`, urn.slice(0, 120));
    } catch { await feedError(key, "LinkedIn could not be reached", urn.slice(0, 120)); }
  } else await feedError(key, "No LinkedIn access token saved: the lead waits in Lead feed review", urn.slice(0, 120));
  const r = await ingest(key, JSON.parse(JSON.stringify(out)));
  return answer(r.error, r.data ?? {});
}
