// One-time Cloudflare set-up for institutions' own addresses (migration 0901), run once AFTER Cloudflare for SaaS is switched
// on for campustwin.org (dashboard: campustwin.org > SSL/TLS > Custom Hostnames > Enable). Safe to run again.
//   1. the CNAME target customers.campustwin.org: a proxied, originless record (AAAA 100::)
//   2. it becomes the fallback origin of the zone's custom hostnames
// Usage: CLOUDFLARE_API_TOKEN=... node scripts/custom-hosts-setup.mjs   (token: Zone DNS Edit + SSL and Certificates Edit)
const token = process.env.CLOUDFLARE_API_TOKEN;
const zone = process.env.CF_ZONE_ID || "050ebc71dec593c3b2c7f69399edf411";
const target = "customers.campustwin.org";
if (!token) { console.error("Set CLOUDFLARE_API_TOKEN"); process.exit(1); }

async function cf(method, path, body) {
  const r = await fetch(`https://api.cloudflare.com/client/v4/zones/${zone}${path}`, {
    method, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined,
  });
  return r.json();
}

const found = await cf("GET", `/dns_records?name=${target}`);
if (!found.success) { console.error("DNS read failed:", JSON.stringify(found.errors)); process.exit(1); }
if (found.result.length) console.log(`DNS: ${target} already exists (${found.result[0].type} ${found.result[0].content}, proxied=${found.result[0].proxied})`);
else {
  const made = await cf("POST", "/dns_records", { type: "AAAA", name: target, content: "100::", proxied: true, comment: "custom hostnames: CNAME target and fallback origin (0901)" });
  console.log(made.success ? `DNS: ${target} created` : `DNS: create failed ${JSON.stringify(made.errors)}`);
}

const fb = await cf("PUT", "/custom_hostnames/fallback_origin", { origin: target });
console.log(fb.success ? `Fallback origin: ${fb.result.origin} (${fb.result.status})` : `Fallback origin failed: ${JSON.stringify(fb.errors)} (is Cloudflare for SaaS switched on?)`);
