// The shell may arrange the menu but never lose a page. For every edition, role and position, with modules on and off, on
// the real registry and the real menu-trim: the pages before (navFor) and the pages a person can reach in the new shell
// (black bar + second menu of every section) are the same set. Run: node scripts/test-shell-menu.mjs  (--list prints them)
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const { outputFiles } = await build({
  stdin: { resolveDir: root, contents: `export { navFor } from "@/lib/nav"; export { shellMenu, FEW } from "@/lib/shell-menu"; export { menuTrim } from "@/lib/menu-trim"; export { opsAway } from "@/lib/ops-link"; export { default as en } from "@/i18n/messages/en";` },
  bundle: true, write: false, format: "esm", platform: "node", jsx: "automatic", alias: { "@": path.join(root, "src") }, logLevel: "error",
  // server-only and the database client are not needed: the trim gets its facts from the stand-in below
  plugins: [{ name: "stand-in", setup(b) {
    b.onResolve({ filter: /^(server-only|next\/.*|@supabase\/.*|@opennextjs\/.*|@\/lib\/supabase\/.*|@\/lib\/session)$/ }, (a) => ({ path: a.path, namespace: "none" }));
    b.onLoad({ filter: /.*/, namespace: "none" }, () => ({ contents: "module.exports = new Proxy({}, { get: () => () => null });", loader: "js" }));
  } }],
});
const { navFor, shellMenu, FEW, menuTrim, opsAway, en } = await import("data:text/javascript;base64," + Buffer.from(outputFiles[0].contents).toString("base64"));

const word = (k) => k.split(".").reduce((o, x) => o?.[x], en) ?? k;
const ALL = Object.fromEntries("fees library homework admissions hr transport hostel student_fees student_leave facilities".split(" ").map((m) => [m, true]));
const TYPES = [[], ["head"], ["deputy_head"], ["governing"], ["dean"], ["dept_head"], ["programme_coord"], ["advisor"], ["faculty"], ["faculty", "dept_head"],
  ["exams_head"], ["exams_deputy"], ["exams_staff"], ["confidential"], ["evaluator"], ["moderator"], ["exam_centre"], ["revaluation"], ["finance_head"],
  ["student_affairs"], ["hostel"], ["librarian"], ["transport_head"], ["erp_coordinator"], ["main_admin"], ["accreditation"], ["medical_officer"], ["registrar"]];
const FACTS = [null, { exam_cell: true, setter: true, duty: true, scripts: true, rider: true, exam_mode: "own" }, { exam_cell: false, setter: false, duty: false, scripts: false, rider: false, exam_mode: "university" }];
const list = process.argv.includes("--list");
const opens = new Set();
let checked = 0, user = 0, few = 0;

for (const edition of ["school", "college", "university"]) for (const role of ["student", "guardian", "subject_teacher", "class_teacher", "principal", "office", "management", "support", "transport"])
  for (const types of role === "student" || role === "guardian" ? [[], ["hostel"]] : TYPES) for (const modules of [ALL, {}]) for (const facts of FACTS) for (const talk of [true, false]) {
    const staff = role !== "student" && role !== "guardian";
    const session = { userId: `u${++user}`, schoolId: 1, role: staff ? "staff" : role, staffRole: staff ? role : null, navRole: role, accessTypes: types, opsAreas: [], teaches: false,
      isUniversityAdmin: false, school: { edition, higherEd: edition !== "school", modules } };
    const rpc = async (fn) => ({ data: fn === "my_menu_facts" ? facts : fn === "link_on_here" ? (facts ? ["desk_campustwin_requests"] : []) : null, error: null });
    const before = navFor(role, modules, edition, types, await menuTrim(session, { rpc }));
    const m = shellMenu(before, { role, edition, types, talkOutside: talk, ops: false });
    const who = `${edition} ${role} [${types}] ${modules === ALL ? "all modules" : "no modules"}`;
    // reachable: few pages all stand in the bar; otherwise every section can be opened and shows only its own pages
    const after = m.few ? [...m.pages] : [...m.sections.flatMap((s) => s.groups.flatMap((g) => g.items))];
    if (m.talk) after.push(m.talk);
    assert.deepEqual(after.map((i) => i.href).sort(), before.map((i) => i.href).sort(), who); // the same pages, none twice
    assert.equal(m.few, before.length - (m.talk ? 1 : 0) <= FEW, who);
    assert.ok(m.daily.length <= 6, who);
    for (const s of m.sections) assert.ok(s.first, `${who}: ${s.id} opens nothing`);
    if (!m.few) for (const i of m.pages) assert.equal(m.sections.filter((s) => s.items.includes(i)).length, 1, `${who}: ${i.href} stands in one section`);
    // someone who works in every Operations area: the same pages, and no section opens on one that leaves CampusTwin
    const away = opsAway(["transport", "library", "hostel", "inventory", "gate"]);
    const o = shellMenu(before, { role, edition, types, talkOutside: talk, ops: true, away });
    for (const s of o.sections) assert.ok(!s.first || !away.includes(s.first.href), `${who}: ${s.id} opens Operations`);
    if (!o.few) for (const s of m.sections) assert.deepEqual(o.sections.find((x) => x.id === s.id).items, s.items, who);
    const c = o.sections.find((s) => s.id === "campus"), k = m.sections.find((s) => s.id === "campus");
    if (c && k) opens.add(`${role}: ${k.first?.href} -> ${c.first?.href ?? "shows its pages"}`);
    checked++; few += m.few;
    if (list && talk && modules === ALL && facts === FACTS[1]) {
      const n = (l) => l.map((i) => (i.href === "/dashboard" ? "Overview" : word(i.labelKey))).join(", ");
      console.log(`\n${who}\n  before ${before.length}: ${n(before)}`);
      if (m.few) console.log(`  black bar: ${n(m.pages)}${m.talk ? ", TALK" : ""}`);
      else console.log(`  daily: ${n(m.daily)}\n${m.sections.map((s) => `  ${s.label}: ${s.groups.map((g) => `${g.name} (${n(g.items)})`).join("; ") || "daily pages only"}`).join("\n")}${m.talk ? "\n  TALK" : ""}`);
    }
  }
console.log(`${checked} menus checked, ${few} of them with up to ${FEW} pages: every page before is there after, once.`);
if (list) console.log([...opens].sort().join("\n"));
