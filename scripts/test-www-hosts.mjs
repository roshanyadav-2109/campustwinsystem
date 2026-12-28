// www.<institution>.campustwin.org: where it goes, and which ones are asked for (src/core/www-hosts.ts)
import test from "node:test";
import assert from "node:assert/strict";
import { withoutWww, missingWww, registerWww } from "../src/core/www-hosts.ts";
test("goes to the same page without www", () => {
  assert.equal(withoutWww("https://www.tsnms.campustwin.org/login?next=%2Fdashboard"), "https://tsnms.campustwin.org/login?next=%2Fdashboard");
  assert.equal(withoutWww("http://WWW.tsnms.campustwin.org/"), "https://tsnms.campustwin.org/");
  for (const a of ["https://tsnms.campustwin.org/", "https://www.campustwin.org/", "https://campustwin.org/", "https://www.a.b.campustwin.org/", "https://www.youruni.ac.in/", "https://www.tsnms.campustwin.org.evil.com/"]) assert.equal(withoutWww(a), null, a);
});
test("asks only for the missing ones, once", () => {
  assert.deepEqual(missingWww(["a", "b", "b", null, "bad slug", "-x"], ["www.a.campustwin.org"]), ["www.b.campustwin.org"]);
});
test("reads every page, makes the missing, survives a refusal", async () => {
  process.env.CF_HOSTNAMES_TOKEN = "made-up"; const posts = [];
  const ask = async (u, o) => ({ json: async () => { if (o.method === "POST") { const h = JSON.parse(o.body).hostname; posts.push(h); return h.includes("no") ? { success: false, errors: [{ code: 1, message: "x" }] } : { success: true }; }
    return u.endsWith("page=1") ? { success: true, result: [{ hostname: "www.a.campustwin.org" }], result_info: { total_pages: 2 } } : { success: true, result: [{ hostname: "www.b.campustwin.org" }], result_info: { total_pages: 2 } }; } });
  assert.deepEqual(await registerWww(["a", "b", "no", "c"], ask), ["www.c.campustwin.org"]); assert.deepEqual(posts, ["www.no.campustwin.org", "www.c.campustwin.org"]);
  assert.deepEqual(await registerWww(["z"], async () => { throw new Error("down"); }), []);
  delete process.env.CF_HOSTNAMES_TOKEN; assert.deepEqual(await registerWww(["z"], ask), []);
});
