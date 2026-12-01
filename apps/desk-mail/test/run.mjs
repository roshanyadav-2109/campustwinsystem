// Run: node --experimental-strip-types test/run.mjs   (from apps/desk-mail)
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { parseMail } from "../src/parse.ts";
import * as w from "../src/sign.ts";
import * as a from "../../desk/src/lib/mail/thread.ts";
import { renderEmail, timelineFor } from "../../desk/src/lib/email-layout.ts";

const fx = (n) => readFileSync(new URL(`./fixtures/${n}`, import.meta.url));
const lim = { maxAttachments: 10, maxAttachmentBytes: 10 * 1024 * 1024, maxTextBytes: 102400 };
let n = 0;
const ok = (name) => { n++; console.log("ok -", name); };

// shared token vector: the Worker and the app mint the same token and each verifies the other's
const s = "test-secret";
const t1 = await w.mintReplyToken(s, 4242), t2 = await a.mintReplyToken(s, 4242);
assert.equal(t1, t2); assert.match(t1, /^[0-9a-f]+x[0-9a-f]{16}$/);
assert.equal(await w.verifyReplyToken(s, t2), "4242"); assert.equal(await a.verifyReplyToken(s, t1.toUpperCase()), "4242");
assert.equal(await a.verifyReplyToken(s, t1.slice(0, -1) + (t1.endsWith("0") ? "1" : "0")), null);
assert.equal(await a.verifyReplyToken("other", t1), null);
assert.ok(`reply+${t1}`.length < 64);
ok("reply token: shared vector, uppercase tolerated, tamper and wrong key rejected");

// signed call
const body = '{"op":"resolve"}', now = 1_800_000_000;
const sg = await w.signCall(s, body, now);
assert.equal(await a.verifyCall(s, body, sg.ts, sg.sig, now + 10), true);
assert.equal(await a.verifyCall(s, body + " ", sg.ts, sg.sig, now + 10), false);
assert.equal(await a.verifyCall(s, body, sg.ts, sg.sig, now + 400), false);
ok("signed call: valid, altered body, stale");

// subject reference
assert.equal(a.refFromSubject("Re: [MIT-26-0048213] hi"), "MIT-26-0048213");
assert.equal(a.refFromSubject("re mit260048213 question"), "MIT-26-0048213");
assert.equal(a.refFromSubject("no reference here 2026"), null);
assert.equal(a.tagSubject("MIT-26-0048213", "Re: Fee query"), "[MIT-26-0048213] Fee query");
ok("subject reference parse and tag");

// parse
let m = await parseMail(fx("plain.eml"), lim);
assert.equal(m.from.address, "asha@gmail.com"); assert.equal(m.messageId, "m1@mail.gmail.com");
assert.deepEqual(m.auth, { spf: "pass", dkim: "pass", dmarc: "pass" });
assert.ok(m.textTrimmed.includes("bonafide") && !m.textTrimmed.includes("Thanks,\nAsha") === false);
ok("plain mail parsed with auth results");

m = await parseMail(fx("reply.eml"), lim);
assert.equal(m.textTrimmed, "I have attached my fee receipt.");
assert.deepEqual(m.references, ["m1@mail.gmail.com", "out1@desk.example"]); assert.equal(m.inReplyTo, "out1@desk.example");
ok("quoted history trimmed, references parsed");

m = await parseMail(fx("auto.eml"), lim);
assert.equal(m.headers.autoSubmitted, "auto-replied"); assert.equal(m.headers.precedence, "bulk");
assert.equal(m.auth.spf, "none");
ok("auto-reply headers surfaced");

m = await parseMail(fx("html-attach.eml"), lim);
assert.ok(m.text.includes("Dear sir") && !m.text.includes("alert") && !m.text.includes("<"));
assert.equal(m.attachments.length, 1); assert.equal(m.attachments[0].name, "receipt.pdf");
ok("html to text without script; attachment name sanitised");
m = await parseMail(fx("html-attach.eml"), { ...lim, maxAttachmentBytes: 5 });
assert.equal(m.attachments.length, 0); assert.equal(m.droppedAttachments.length, 1);
m = await parseMail(fx("plain.eml"), { ...lim, maxTextBytes: 20 });
assert.ok(m.text.includes("[message shortened]"));
ok("attachment and text limits");

// layout
const out = renderEmail({
  institution: { name: 'MIT <b>College</b>', color: "#7f1d1d", address: "1 Main Road, Pune", logoUrl: "javascript:alert(1)" },
  heading: "We have received your request", paragraphs: ["Hello <script>x</script>", "> quoted"],
  reference: { ref: "MIT-26-0048213", statusLabel: "Received", expectedBy: "3 Dec 2026" }, timeline: timelineFor("open"),
  button: { label: "Track your request", url: "https://desk.campustwin.org/t/abc" }, replyHint: true, dontForward: true,
});
assert.ok(!out.html.includes("<script>x") && !out.html.includes("javascript:") && out.html.includes("&lt;b&gt;College"));
assert.ok(out.html.includes("Powered by") && out.html.includes("Eternity Desk") && out.text.includes("Powered by Eternity Desk"));
assert.ok(out.text.includes("Your request MIT-26-0048213") && out.text.includes("Track your request: https://"));
ok("layout escapes, drops bad urls, always carries the Eternity footer, text mirrors structure");

console.log(`\n${n} groups passed`);
