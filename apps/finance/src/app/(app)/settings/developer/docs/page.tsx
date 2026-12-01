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

const TALLY_RUN = `# PowerShell
.\\eternity-tally-sync.ps1 -Key efn_... -DryRun
.\\eternity-tally-sync.ps1 -Key efn_... -CreateLedgers -Every 5
# if PowerShell refuses to run the file:
powershell -ExecutionPolicy Bypass -File .\\eternity-tally-sync.ps1 -Key efn_... -DryRun

# Node.js
node eternity-tally-sync.mjs --key efn_... --dry-run
node eternity-tally-sync.mjs --key efn_... --create-ledgers --every 5`;

export default async function ApiGuide() {
  await requireOwnerOrHead();
  return (
    <div className="space-y-6">
      <p className="text-[13px] text-cx-text-2"><a className={linkCls} href="/settings/developer">Back to keys and webhooks</a> · <a className={linkCls} href="/api/v1/openapi.json">OpenAPI file</a> · <a className={linkCls} href="#tally">TallyPrime helper</a></p>
      <Section title="Basics">
        <div className="space-y-2 text-[13.5px] text-cx-text-2">
          <p>Base address: your Eternity Finance address followed by <span className="font-mono">/api/v1</span>. Send the key as <span className="font-mono">Authorization: Bearer efn_...</span>. Everything is JSON.</p>
          <p>Lists return <span className="font-mono">{`{"data": [...], "next_cursor": "123"}`}</span>. Pass the cursor back as <span className="font-mono">?cursor=123</span> until it is null. Vouchers are listed in posting order, so the cursor also works as &quot;everything posted since I last looked&quot;.</p>
          <p>Errors look like <span className="font-mono">{`{"error": {"code": "missing_scope", "message": "..."}}`}</span> with status 400, 401, 402, 403, 404, 409, 422 or 429. Each key may make 300 calls a minute unless you set another limit; answers carry <span className="font-mono">X-RateLimit-Remaining</span> and, when over, <span className="font-mono">Retry-After</span>.</p>
          <p>Writes accept an <span className="font-mono">Idempotency-Key</span> header (up to 80 characters): the same key with the same body returns the first answer for 24 hours. You can also send <span className="font-mono">external_ref</span> (your own number): a second draft with the same one is refused with 409 and the first draft&apos;s id.</p>
          <p>Writes only ever make <strong>drafts</strong> (and customers or vendors). Someone with the right role posts them in the app, where approval rules and locked periods apply. A key cannot post, cancel, delete or change a posted voucher. Bank account numbers are shown as their last 4 digits; phone numbers and emails of fee payers are not available.</p>
          <p>Keys can be limited to your office&apos;s IP addresses, expire after up to 2 years, and are stored here only as a fingerprint. Every call appears in the audit trail as <span className="font-mono">API key: name</span>.</p>
          <pre className={code}>{`curl -H "Authorization: Bearer efn_..." "https://<your-address>/api/v1/vouchers?status=posted&lines=1&limit=50"`}</pre>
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
            (the same event id each time, so deduplicate on <span className="font-mono">id</span>), then marked failed. Ten failures in a row switch the address off. Use &quot;Send test event&quot; on the Developer page to try your receiver.
          </p>
          <pre className={code}>{VERIFY}</pre>
          <Table head={[{ label: "Event" }, { label: "When" }]}>
            {EVENTS.map((e) => <tr key={e.code}><td className={td}><span className="font-mono text-[12px]">{e.code}</span></td><td className={td}>{e.note}</td></tr>)}
          </Table>
        </div>
      </Section>
      <div id="tally" />
      <Section title="TallyPrime live sync" desc="A small program that runs on a computer in your office. Eternity never connects into your network.">
        <div className="space-y-3 text-[13.5px] text-cx-text-2">
          <p>
            The helper asks Eternity for vouchers posted since its last run (using a key with only <span className="font-mono">vouchers:read</span>) and hands each one to TallyPrime&apos;s own local server on port 9000.
            It remembers its place after every voucher, so it never repeats or skips one, and stops with a message if Tally refuses something. Download one version:
          </p>
          <p>
            <a className={linkCls} href="/tally-sync/eternity-tally-sync.ps1" download>Windows PowerShell (eternity-tally-sync.ps1)</a> · <a className={linkCls} href="/tally-sync/eternity-tally-sync.mjs" download>Node.js 18 or newer (eternity-tally-sync.mjs)</a>
          </p>
          <ol className="list-decimal space-y-1 pl-5">
            <li>In TallyPrime press <span className="font-mono">F1 (Help) &gt; Settings &gt; Connectivity</span> and set &quot;TallyPrime acts as&quot; to Server (or Both), port 9000. Open the company that should receive the vouchers.</li>
            <li>Make a key above with access <span className="font-mono">vouchers:read</span> only, and, if the computer has a fixed internet address, allow just that address. Copy the key.</li>
            <li>Try it without touching Tally. It reads from Eternity and writes the XML it would send into a folder next to the script, and remembers nothing.</li>
            <li>Run it for real. Add the option to keep it running and check every 5 minutes, or schedule it with Windows Task Scheduler.</li>
          </ol>
          <pre className={code}>{TALLY_RUN}</pre>
          <p>
            Options: <span className="font-mono">ETERNITY_URL</span> (default this site), <span className="font-mono">ETERNITY_KEY</span>, <span className="font-mono">TALLY_URL</span> (default http://localhost:9000), <span className="font-mono">TALLY_COMPANY</span> (exact company name), <span className="font-mono">--since</span> (first run only, a date and time such as 2026-04-01T00:00:00Z),
            <span className="font-mono"> --create-ledgers</span> (creates any ledger Tally does not have yet, using the account&apos;s Tally group), <span className="font-mono">--max</span> (stop after this many), <span className="font-mono">--state</span> and <span className="font-mono">--log</span> (files; defaults beside the script).
          </p>
          <p>
            Each voucher goes in as a Tally voucher of the matching type (Sales, Purchase, Receipt, Payment, Contra, Credit Note, Debit Note, otherwise Journal) with the same number and date, one entry per ledger, and an id (<span className="font-mono">eternity-finance-&lt;id&gt;</span>) so Tally can tell it is the same voucher.
            Customers and vendors become ledgers under Sundry Debtors or Sundry Creditors. A cancelled voucher is not removed from Tally: its reversal arrives as an ordinary posted voucher. The log file lists every voucher sent or refused.
          </p>
        </div>
      </Section>
    </div>
  );
}
