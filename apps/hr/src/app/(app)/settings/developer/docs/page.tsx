import { requireOwnerOrHead } from "@/lib/context";
import { SCOPES, EVENTS, ENDPOINTS } from "@/lib/api-spec";
import { Section, Table, td, linkCls } from "@/components/ui";

export const metadata = { title: "API guide" };

const code = "overflow-x-auto rounded-md border border-cx-line bg-cx-raised p-3 font-mono text-[12px] leading-5 text-cx-text";

const VERIFY = `// Node.js: verify a webhook (use the RAW request body, not parsed JSON)
import { createHmac, timingSafeEqual } from "node:crypto";
function verify(rawBody, headers, secret) {
  const ts = headers["x-eternity-timestamp"];
  if (Math.abs(Date.now() / 1000 - Number(ts)) > 300) return false; // replay window: 5 minutes
  const want = "v1=" + createHmac("sha256", secret).update(ts + "." + rawBody).digest("hex");
  const got = headers["x-eternity-signature"];
  return got.length === want.length && timingSafeEqual(Buffer.from(got), Buffer.from(want));
}`;

export default async function ApiGuide() {
  await requireOwnerOrHead();
  return (
    <div className="space-y-6">
      <p className="text-[13px] text-cx-text-2"><a className={linkCls} href="/settings/developer">Back to keys and webhooks</a> · <a className={linkCls} href="/api/v1/openapi.json">OpenAPI file</a></p>
      <Section title="Basics">
        <div className="space-y-2 text-[13.5px] text-cx-text-2">
          <p>Base address: your Eternity HR address followed by <span className="font-mono">/api/v1</span>. Send the key as <span className="font-mono">Authorization: Bearer ehr_...</span>. Everything is JSON.</p>
          <p>Lists return <span className="font-mono">{`{"data": [...], "next_cursor": "123"}`}</span>. Pass the cursor back as <span className="font-mono">?cursor=123</span> until it is null. <span className="font-mono">updated_since</span> (ISO 8601) fetches only what changed.</p>
          <p>Errors look like <span className="font-mono">{`{"error": {"code": "missing_scope", "message": "..."}}`}</span> with status 400, 401, 403, 404, 409, 422 or 429. Each key may make 300 calls a minute; answers carry <span className="font-mono">X-RateLimit-Remaining</span> and, when over, <span className="font-mono">Retry-After</span>.</p>
          <p>Writes accept an <span className="font-mono">Idempotency-Key</span> header (up to 80 characters). Repeating the same key with the same body returns the first answer for 24 hours, so a retry never adds a person twice.</p>
          <p>Identity numbers (PAN, Aadhaar), bank details, dates of birth, personal emails and leave reasons are never available through the API. Payroll needs a key made by someone who can see pay, and every payroll read is logged as a salary view.</p>
          <pre className={code}>{`curl -H "Authorization: Bearer ehr_..." "https://<your-address>/api/v1/employees?limit=50&updated_since=2026-11-01T00:00:00Z"`}</pre>
        </div>
      </Section>
      <Section title="Access (scopes)">
        <Table head={[{ label: "Scope" }, { label: "Lets the key" }]}>
          {SCOPES.map((s) => <tr key={s.code}><td className={td}><span className="font-mono text-[12px]">{s.code}</span></td><td className={td}>{s.label}{s.note ? `. ${s.note}` : ""}</td></tr>)}
        </Table>
      </Section>
      <Section title="Endpoints">
        <div className="space-y-5">
          {ENDPOINTS.map((e) => (
            <div key={e.method + e.path}>
              <p className="text-[13.5px] text-cx-text"><span className="mr-2 inline-block w-12 font-mono text-[12px] font-semibold">{e.method}</span><span className="font-mono text-[13px]">{e.path}</span> <span className="ml-2 font-mono text-[11.5px] text-cx-muted">{e.scope}</span></p>
              <p className="mt-0.5 text-[13px] text-cx-text-2">{e.summary}</p>
              {e.params && <ul className="mt-1 text-[12.5px] text-cx-text-2">{e.params.map((p) => <li key={p.name}><span className="font-mono">{p.name}</span> ({p.in}) {p.desc}</li>)}</ul>}
              {e.body && <pre className={code + " mt-2"}>{e.body}</pre>}
              <pre className={code + " mt-2"}>{e.example}</pre>
            </div>
          ))}
        </div>
      </Section>
      <Section title="Webhooks">
        <div className="space-y-3 text-[13.5px] text-cx-text-2">
          <p>
            Each message is a POST of JSON <span className="font-mono">{`{"id", "type", "created_at", "org_id", "data"}`}</span> with headers <span className="font-mono">X-Eternity-Event, X-Eternity-Delivery, X-Eternity-Timestamp</span> and <span className="font-mono">X-Eternity-Signature: v1=&lt;hex&gt;</span>,
            the HMAC-SHA256 of <span className="font-mono">timestamp + &quot;.&quot; + raw body</span> with your address&apos;s secret. Answer with any 2xx within 8 seconds. Otherwise it is retried after 1 minute, 5 minutes, 15 minutes, 1 hour, 3 hours, 6 hours and 12 hours
            (the same event id each time, so deduplicate on <span className="font-mono">id</span>), then marked failed. Ten failures in a row switch the address off.
          </p>
          <pre className={code}>{VERIFY}</pre>
          <Table head={[{ label: "Event" }, { label: "When" }]}>
            {EVENTS.map((e) => <tr key={e.code}><td className={td}><span className="font-mono text-[12px]">{e.code}</span></td><td className={td}>{e.note}</td></tr>)}
          </Table>
        </div>
      </Section>
    </div>
  );
}
