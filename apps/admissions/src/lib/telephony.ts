import "server-only";

// Calling through the institution's own cloud telephony (1050): click-to-call (the provider rings the counsellor's line first, then the
// enquiry) and reading the provider's call events into one shape for adm.connector_call (1047's adm.call_event):
//   {from, to, direction: in | out | missed, duration_sec, status: answered | no_answer | busy | failed, recording_url, ref, agent_phone}
// Providers: Exotel (Calls/connect), Knowlarity (makecall), Ozonetel CloudAgent (AgentManualDial), MyOperator (OBD API), Twilio Voice.
// THE DEMO NEVER CALLS (the build flag and the database are both checked by the caller).
export type CallKeys = { provider: string; config: Record<string, unknown>; secret: string | null; to: string; agentPhone: string | null; agentRef: string | null; callbackUrl: string };
export type CallResult = { ok: true; ref: string } | { ok: false; error: string };

const s = (v: unknown) => (v == null ? "" : String(v));
const T = 10000;
function keys(secret: string | null): Record<string, string> {
  try { const o = secret ? JSON.parse(secret) : {}; return o && typeof o === "object" ? Object.fromEntries(Object.entries(o).map(([k, v]) => [k, String(v)])) : {}; } catch { return {}; }
}
const e164 = (raw: string | null) => { const d = (raw ?? "").replace(/\D/g, "").replace(/^0+/, ""); return d.length === 10 ? `+91${d}` : d.length >= 11 ? `+${d}` : ""; };
const local = (raw: string | null) => { const d = (raw ?? "").replace(/\D/g, ""); return d.length >= 10 ? d.slice(-10) : d; };
async function json(res: Response): Promise<Record<string, unknown> | null> { try { return (await res.json()) as Record<string, unknown>; } catch { return null; } }

export async function placeCall(k: CallKeys): Promise<CallResult> {
  const c = k.config, x = keys(k.secret);
  if (!k.to) return { ok: false, error: "This enquiry has no phone number." };
  if (!k.agentPhone) return { ok: false, error: "Set your calling line first." };
  try {
    switch (k.provider) {
      case "exotel": {
        const sid = s(c.account_sid), host = s(c.subdomain) || "api.exotel.com";
        if (!sid || !c.api_key || !x.api_token || !c.caller_id || !/^api(\.in)?\.exotel\.com$/.test(host)) return { ok: false, error: "Exotel click-to-call needs the account SID, API key, API token and ExoPhone." };
        const form = new URLSearchParams({ From: local(k.agentPhone), To: local(k.to), CallerId: s(c.caller_id), CallType: "trans", StatusCallback: k.callbackUrl, "StatusCallbackEvents[0]": "terminal", Record: "true" });
        const res = await fetch(`https://${host}/v1/Accounts/${encodeURIComponent(sid)}/Calls/connect.json`, {
          method: "POST", redirect: "manual", signal: AbortSignal.timeout(T),
          headers: { Authorization: `Basic ${btoa(`${s(c.api_key)}:${x.api_token}`)}`, "Content-Type": "application/x-www-form-urlencoded" }, body: form.toString(),
        });
        const j = await json(res);
        const call = j?.Call as { Sid?: string } | undefined;
        if (res.ok && call?.Sid) return { ok: true, ref: call.Sid };
        return { ok: false, error: `Exotel ${res.status}: ${s((j?.RestException as { Message?: string } | undefined)?.Message ?? "refused").slice(0, 150)}` };
      }
      case "knowlarity": {
        if (!c.k_number || !x.api_key || !x.auth_token) return { ok: false, error: "Knowlarity click-to-call needs the Knowlarity number, x-api-key and authorization key." };
        const res = await fetch("https://kpi.knowlarity.com/Basic/v1/account/call/makecall", {
          method: "POST", redirect: "manual", signal: AbortSignal.timeout(T),
          headers: { "x-api-key": x.api_key, Authorization: x.auth_token, "Content-Type": "application/json" },
          body: JSON.stringify({ k_number: e164(s(c.k_number)), agent_number: e164(k.agentPhone), customer_number: e164(k.to), ...(c.caller_id ? { caller_id: e164(s(c.caller_id)) } : {}) }),
        });
        const j = await json(res);
        const ok = j?.success as { call_id?: string; status?: string } | undefined;
        if (res.ok && ok) return { ok: true, ref: s(ok.call_id || "knowlarity") };
        return { ok: false, error: `Knowlarity ${res.status}: ${s((j?.error as { message?: string } | undefined)?.message ?? j?.message ?? "refused").slice(0, 150)}` };
      }
      case "ozonetel": {
        if (!c.username || !c.campaign || !x.api_key || !k.agentRef) return { ok: false, error: "Ozonetel click-to-call needs the user name, campaign, API key and your agent id (My devices, Calling line)." };
        const q = new URLSearchParams({ api_key: x.api_key, username: s(c.username), agentID: k.agentRef, campaignName: s(c.campaign), customerNumber: local(k.to), format: "json" });
        const res = await fetch(`https://in1-ccaas-api.ozonetel.com/CAServices/AgentManualDial.php?${q.toString()}`, { method: "GET", redirect: "manual", signal: AbortSignal.timeout(T) });
        const j = await json(res);
        if (res.ok && /success|queued/i.test(s(j?.status ?? j?.message))) return { ok: true, ref: s(j?.ucid ?? "ozonetel") };
        return { ok: false, error: `Ozonetel ${res.status}: ${s(j?.message ?? j?.status ?? "refused").slice(0, 150)}` };
      }
      case "myoperator": {
        if (!c.company_id || !c.public_ivr_id || !x.api_key || !x.secret_token || !k.agentRef) return { ok: false, error: "MyOperator click-to-call needs the company id, public IVR id, API key, secret token and your user id (My devices, Calling line)." };
        const ref = crypto.randomUUID();
        const res = await fetch("https://obd-api.myoperator.co/obd-api-v1", {
          method: "POST", redirect: "manual", signal: AbortSignal.timeout(T),
          headers: { "x-api-key": x.api_key, "Content-Type": "application/json" },
          body: JSON.stringify({ company_id: s(c.company_id), secret_token: x.secret_token, type: "1", user_id: k.agentRef, number: e164(k.to), public_ivr_id: s(c.public_ivr_id), reference_id: ref }),
        });
        const j = await json(res);
        if (res.ok && (j?.status === "success" || j?.code === 200)) return { ok: true, ref };
        return { ok: false, error: `MyOperator ${res.status}: ${s(j?.message ?? j?.details ?? "refused").slice(0, 150)}` };
      }
      case "twilio_voice": {
        const sid = s(c.account_sid);
        if (!/^AC[0-9a-f]{32}$/.test(sid) || !x.auth_token || !c.from) return { ok: false, error: "Twilio Voice needs the account SID, auth token and Twilio number." };
        const to = e164(k.to).replace(/[^+\d]/g, "");
        const form = new URLSearchParams({ To: e164(k.agentPhone), From: s(c.from), StatusCallback: k.callbackUrl,
          Twiml: `<Response><Dial callerId="${s(c.from).replace(/[^+\d]/g, "")}" record="record-from-answer">${to}</Dial></Response>` });
        const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Calls.json`, {
          method: "POST", redirect: "manual", signal: AbortSignal.timeout(T),
          headers: { Authorization: `Basic ${btoa(`${sid}:${x.auth_token}`)}`, "Content-Type": "application/x-www-form-urlencoded" }, body: form.toString(),
        });
        const j = await json(res);
        if (res.ok && j?.sid) return { ok: true, ref: s(j.sid) };
        return { ok: false, error: `Twilio ${res.status}: ${s(j?.message ?? "refused").slice(0, 150)}` };
      }
      default: return { ok: false, error: "This provider has no click-to-call." };
    }
  } catch (e) {
    return { ok: false, error: e instanceof Error && e.name === "TimeoutError" ? "The calling provider did not answer in 10 seconds." : "The calling provider could not be reached." };
  }
}

// ---------- call events: any of the providers' field names, read case-insensitively
const pick = (o: Record<string, string>, names: string[]) => { for (const n of names) { const v = o[n.toLowerCase()]; if (v) return v; } return ""; };
function seconds(v: string): number | null {
  if (!v) return null;
  if (/^\d{1,2}:\d{2}:\d{2}$/.test(v)) { const [h, m, x] = v.split(":").map(Number); return h * 3600 + m * 60 + x; }
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n >= 0 && n <= 86400 ? n : null;
}
export type CallEvent = { from: string; to: string; direction: "in" | "out" | "missed"; duration_sec: number | null; status: string; recording_url: string | null; ref: string; agent_phone: string | null };

export function readCallEvent(raw: Record<string, unknown>): CallEvent | null {
  // flatten one level (Ozonetel posts a "data" JSON string; some send {call: {...}})
  const flat: Record<string, string> = {};
  const add = (o: Record<string, unknown>) => { for (const [k, v] of Object.entries(o)) if (v != null && typeof v !== "object") flat[k.toLowerCase()] = String(v).slice(0, 600); };
  add(raw);
  for (const v of Object.values(raw)) {
    if (v && typeof v === "object" && !Array.isArray(v)) add(v as Record<string, unknown>);
    if (typeof v === "string" && v.startsWith("{")) { try { add(JSON.parse(v)); } catch { /* not JSON */ } }
  }
  const ref = pick(flat, ["CallSid", "call_sid", "uuid", "call_id", "callid", "monitorUCID", "UCID", "reference_id", "ref", "id"]);
  const dirRaw = pick(flat, ["Direction", "Call_Type", "call_type", "CallType", "Type", "direction", "event_type"]).toLowerCase();
  const stRaw = pick(flat, ["Status", "CallStatus", "DialCallStatus", "call_status", "status", "Disposition"]).toLowerCase();
  let from = pick(flat, ["From", "CallFrom", "caller_number", "customer_number", "CallerID", "caller_id", "from"]);
  let to = pick(flat, ["To", "CallTo", "DialWhomNumber", "destination", "to", "called_number"]);
  let agent = pick(flat, ["AgentPhone", "agent_number", "AgentNumber", "agent_phone", "DialWhomNumber"]) || null;
  let direction: CallEvent["direction"] = /in/.test(dirRaw) && !/manual|api|progressive|outbound/.test(dirRaw) ? "in" : /missed/.test(dirRaw) ? "missed" : dirRaw ? "out" : "in";
  const status = /answer|complete|connected|success/.test(stRaw) && !/no.?answer|notanswer|unanswer/.test(stRaw) ? "answered"
    : /busy/.test(stRaw) ? "busy" : /fail|cancel/.test(stRaw) ? "failed" : stRaw ? "no_answer" : "answered";
  if (direction === "in" && status !== "answered") direction = "missed";
  // click-to-call (Exotel connect, Twilio): the provider dialled the counsellor first (From = agent), the enquiry is To
  if (direction === "out" && !agent) { agent = from || null; }
  if (direction === "out" && agent && from === agent && !to) { to = from; from = ""; }
  if (!ref || !(from || to)) return null;
  return { from, to, direction, duration_sec: seconds(pick(flat, ["ConversationDuration", "DialCallDuration", "CallDuration", "call_duration", "Duration", "duration", "billsec"])),
    status, recording_url: (pick(flat, ["RecordingUrl", "call_recording", "AudioFile", "recording_url", "recording"]) || null), ref: ref.slice(0, 120), agent_phone: agent };
}
