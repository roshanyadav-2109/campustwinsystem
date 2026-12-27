import { SOON_MODULES } from "@/core/routes";
import { hw } from "@/lib/words";
import { getSession, getCurrentYear } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { guardTab } from "@/lib/access";
import { strParam } from "@/lib/utils";
import { Btn, Tabs, Track } from "@/ui/parts";
import { Insight, InsightRow, Sign } from "@/ui/kit";
import { Facts, None, Records } from "@/components/student/record-list";
import { Line } from "@/components/student/records";
import { SettingsHead } from "@/components/settings/kit";
import { ChangeFilters, ChangePlan } from "@/components/settings/plan-parts";
import { getOwnerSettings } from "@/lib/data/management";
import { analyticsConfigured, hostDetail } from "@/lib/console/health";
import { nowMs } from "@/lib/clock";

// School admin: the office's and principal's view of their own school on
// CampusTwin: plan and modules, everything that changed and who signed in, and
// how their portal is running. Everything here is read with the signed-in
// user's own access, so it only ever shows this school (or, for a central
// admin, the campus they are working in).

type SP = Promise<Record<string, string | string[] | undefined>>;
type View = "overview" | "activity" | "access" | "signins" | "health";
const BASE = "/dashboard/settings/admin";
const TITLE = "Plan, activity and health";
const MODULES: { key: string; label: string }[] = [
  { key: "fees", label: "Fees" }, { key: "library", label: "Library" }, { key: "homework", label: "Homework" },
  { key: "admissions", label: "Admissions" }, { key: "hr", label: "Staff leave" }, { key: "transport", label: "Transport" },
];
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" }) : "Never");
const ROLE: Record<string, string> = { staff: "Staff", guardian: "Parent", student: "Student" };
const rupees = (paise: number) => `₹${Math.round(paise / 100).toLocaleString("en-IN")}`;

export default async function SchoolAdminPage({ searchParams }: { searchParams: SP }) {
  const denied = await guardTab(BASE);
  if (denied) return denied;
  const session = (await getSession())!;
  const sp = await searchParams;
  const views: { view: View; label: string }[] = [
    { view: "overview", label: "Plan and use" }, { view: "activity", label: "Changes" },
    { view: "access", label: "Logins" }, { view: "signins", label: "Sign-ins" }, { view: "health", label: "Is it working" },
  ];
  const view = (views.find((v) => v.view === strParam(sp.view))?.view ?? "overview") as View;
  const tabs = <Tabs label="Plan, activity and health" items={views.map((v) => ({ href: v.view === "overview" ? BASE : `${BASE}?view=${v.view}`, label: v.label, active: v.view === view }))} />;
  if (view === "overview") return <Overview schoolId={session.schoolId} tabs={tabs} />;
  return (
    <div>
      <SettingsHead title={TITLE} actions={view === "access" ? <Btn href="/dashboard/settings/access">Give or remove access</Btn> : view === "activity" ? <Btn href="/dashboard/settings/access-log">Full access log</Btn> : undefined} />
      {tabs}
      {view === "activity" && <Activity who={strParam(sp.who) ?? undefined} what={strParam(sp.what) ?? undefined} />}
      {view === "access" && <Logins />}
      {view === "signins" && <SignIns />}
      {view === "health" && <Health slug={session.school.slug} />}
    </div>
  );
}

async function Overview({ schoolId, tabs }: { schoolId: number; tabs: React.ReactNode }) {
  const supabase = await createClient();
  const year = await getCurrentYear();
  const owner = await getOwnerSettings();   // plan changes belong to the head of the institution (0249)
  const [{ data: me }, { data: catalog }, { data: requests }, students, staff, { data: logins }] = await Promise.all([
    supabase.from("school").select("plan, modules").eq("id", schoolId).single(),
    supabase.rpc("campustwin_plan_catalog" as never),
    supabase.from("plan_request" as never).select("requested_plan, status, created_at").order("created_at", { ascending: false }).limit(5),
    year ? supabase.from("student_enrollment").select("id", { count: "exact", head: true }).eq("academic_year_id", year.id).eq("status", "active") : Promise.resolve({ count: 0 }),
    supabase.from("staff").select("id", { count: "exact", head: true }),
    supabase.rpc("my_school_logins" as never),
  ]);
  const plans = (catalog ?? []) as { code: string; name: string; price_paise: number; modules: Record<string, boolean> }[];
  const mods = (me?.modules ?? {}) as Record<string, boolean>;
  const current = plans.find((p) => p.code === me?.plan);
  const pending = ((requests ?? []) as { requested_plan: string; status: string }[]).find((r) => r.status === "pending");
  const loginRows = (logins ?? []) as { role: string; last_sign_in_at: string | null }[];
  const active30 = loginRows.filter((l) => l.last_sign_in_at && nowMs() - Date.parse(l.last_sign_in_at) < 30 * 86_400_000).length;
  const count = (r: unknown) => ((r as { count: number | null }).count ?? 0).toLocaleString("en-IN");
  const asked = pending ? plans.find((p) => p.code === pending.requested_plan)?.name ?? pending.requested_plan : null;
  return (
    <div>
      <SettingsHead title={TITLE} actions={owner.settings && !asked ? <ChangePlan plans={plans.map((p) => ({ code: p.code, name: p.name }))} current={me?.plan ?? ""} /> : undefined} />
      {tabs}
      {asked && owner.settings && <Line>Your request to move to {asked} is with the Eternity team. Once approved, what it adds switches on by itself.</Line>}
      <InsightRow>
        <Insight title="Your plan" figure={current?.name ?? me?.plan ?? "None"} word={current?.price_paise ? `${rupees(current.price_paise)} a student a year` : undefined} />
        <Insight title="Students this year" figure={count(students)} />
        <Insight title="Staff" figure={count(staff)} />
        <Insight title="Logins" figure={loginRows.length.toLocaleString("en-IN")} word={`${active30.toLocaleString("en-IN")} used in the last 30 days`} />
      </InsightRow>
      <h2 className="t-h2 mb-3 mt-8 text-ink-900">What each plan has</h2>
      <div className="overflow-x-auto">
        <table className="kc-table w-full min-w-[560px] text-left">
          <thead><tr><th scope="col" style={{ width: "24%" }}>Part</th><th scope="col" className="text-center">{await hw("Your school")}</th>{plans.map((p) => <th key={p.code} scope="col" className="text-center">{p.name}{p.code === me?.plan && <small className="block font-normal">Yours</small>}</th>)}</tr></thead>
          <tbody>
            {MODULES.map((m) => (
              <tr key={m.key}><th scope="row">{m.label}</th><td className="text-center">{mods[m.key] ? "On" : m.key in SOON_MODULES ? "Coming soon" : "Off"}</td>{plans.map((p) => <td key={p.code} className="text-center">{p.modules[m.key] ? <Sign kind="ok" label="Included" /> : <span className="sr-only">Not included</span>}</td>)}</tr>
            ))}
            <tr><th scope="row">Price, a student a year</th><td />{plans.map((p) => <td key={p.code} className="text-center tabular">{p.price_paise ? rupees(p.price_paise) : "Ask us"}</td>)}</tr>
          </tbody>
        </table>
      </div>
      <p className="mt-4">Attendance, marks, timetable, report cards, calendar and announcements are in every plan.{!owner.settings && ` Only the ${owner.title.toLowerCase()} can ask for a plan change.`}</p>
    </div>
  );
}

async function Activity({ who, what }: { who?: string; what?: string }) {
  const supabase = await createClient();
  let q = supabase.schema("audit" as never).from("audit_log" as never).select("at, actor_name, action, entity, label, fields").order("at", { ascending: false }).limit(300);
  if (who) q = q.eq("actor_name", who);
  if (what) q = q.eq("entity", what);
  const [{ data }, { data: facets }] = await Promise.all([q, supabase.schema("audit" as never).from("audit_log" as never).select("actor_name, entity").order("at", { ascending: false }).limit(2000)]);
  const rows = (data ?? []) as { at: string; actor_name: string; action: string; entity: string; label: string | null; fields: string[] }[];
  const fx = (facets ?? []) as { actor_name: string; entity: string }[];
  const people = [...new Set(fx.map((f) => f.actor_name))].sort();
  const kinds = [...new Set(fx.map((f) => f.entity))].sort();
  const words = (f: string) => f.replace(/_id$/, "").replace(/_/g, " ");
  const did = (r: (typeof rows)[number]) => `${r.action.charAt(0).toUpperCase()}${r.action.slice(1)} ${r.entity.toLowerCase()}`;
  return (
    <>
      <ChangeFilters base={BASE} who={who ?? ""} what={what ?? ""} people={people} kinds={kinds} />
      <Records art="no-results" label="Changes" none={who || what ? "No changes match." : "No changes yet."}
        columns={[{ label: "Who", width: "22%" }, { label: "Did" }, { label: "Record" }, { label: "Parts changed", wide: true }, { label: "When" }]}
        rows={rows.map((r, i) => ({ id: i, name: did(r), cells: [r.actor_name, did(r), r.label, r.fields.length > 3 ? `${r.fields.slice(0, 3).map(words).join(", ")} and ${r.fields.length - 3} more` : r.fields.map(words).join(", "), when(r.at)],
          body: <Facts facts={[["Who", r.actor_name], ["Did", did(r)], ["Record", r.label], ["Parts changed", r.fields.map(words).join(", ")], ["When", when(r.at)]]} /> }))} />
      {rows.length === 300 && <p className="mt-3">The latest 300 are shown. Use the filters for older ones.</p>}
    </>
  );
}

const roles = [{ value: "", label: "All" }, ...Object.entries(ROLE).map(([value, label]) => ({ value, label }))];
async function Logins() {
  const { data } = await (await createClient()).rpc("my_school_logins" as never);
  const people = (data ?? []) as { full_name: string; role: string; email: string | null; created_at: string; last_sign_in_at: string | null }[];
  return (
    <Records label="Logins" none="No logins yet." search="Name or email" filters={[{ key: "role", label: "Signs in as", options: roles }]}
      columns={[{ label: "Person", width: "28%" }, { label: "Email", wide: true }, { label: "Signs in as" }, { label: "Last signed in" }]}
      rows={people.map((p, i) => ({ id: i, name: p.full_name, find: p.email ?? "", tags: { role: p.role }, cells: [p.full_name, p.email, ROLE[p.role] ?? p.role, when(p.last_sign_in_at)] }))} />
  );
}

async function SignIns() {
  const { data } = await (await createClient()).rpc("my_school_sign_ins" as never, { p_limit: 300 } as never);
  const events = (data ?? []) as { at: string; full_name: string; role: string; email: string | null }[];
  return (
    <Records label="Sign-ins" none="No sign-ins yet." search="Name or email" filters={[{ key: "role", label: "As", options: roles }]}
      columns={[{ label: "Person", width: "34%" }, { label: "Email", wide: true }, { label: "As" }, { label: "When" }]}
      rows={events.map((e, i) => ({ id: i, name: e.full_name, find: e.email ?? "", tags: { role: e.role }, cells: [e.full_name, e.email, ROLE[e.role] ?? e.role, when(e.at)] }))} />
  );
}

async function Health({ slug }: { slug: string }) {
  const supabase = await createClient();
  const t0 = nowMs();
  const { error } = await supabase.from("class").select("id", { count: "exact", head: true });
  const dbMs = nowMs() - t0;
  const host = `${slug}${process.env.NEXT_PUBLIC_HOST_SUFFIX || ""}.${process.env.NEXT_PUBLIC_BASE_DOMAIN || "campustwin.org"}`;
  const d = analyticsConfigured() ? await hostDetail(host, "24h").catch(() => null) : null;
  const errPct = d && d.requests ? (d.errors / d.requests) * 100 : 0;
  const ok = !error && errPct < 1;
  const share = (n: number) => Math.round((n / Math.max(1, d?.requests ?? 1)) * 100);
  const DEVICE: Record<string, string> = { desktop: "Computer", mobile: "Phone", tablet: "Tablet" };
  return (
    <div className="grid gap-9">
      <div>
        <p className="flex items-center gap-3 text-[17px] font-semibold text-ink-900"><Sign kind={ok ? "ok" : "no"} />{ok ? "Everything is working" : error ? await hw("Your school's data is not responding") : "Some pages are failing"}</p>
        <p className="mt-1">{host}</p>
      </div>
      <InsightRow>
        <Insight title="Data answers in" figure={error ? "No answer" : `${dbMs} ms`} bad={!!error} word="Measured just now" />
        {d ? <Insight title="Visits" figure={d.visits.toLocaleString("en-IN")} word="last 24 hours" /> : null}
        {d ? <Insight title="Pages opened" figure={d.requests.toLocaleString("en-IN")} word="last 24 hours" /> : null}
        {d ? <Insight title="Pages that failed" figure={d.errors.toLocaleString("en-IN")} bad={errPct >= 1} word={d.requests ? `${errPct.toFixed(2)}% of pages, last 24 hours` : "last 24 hours"} /> : null}
      </InsightRow>
      {d && d.devices.length > 0 && (
        <section><h2 className="t-h2 mb-4 text-ink-900">How people open it</h2>
          <ul className="grid gap-3">{d.devices.map((x) => <li key={x.key} className="grid grid-cols-[90px_minmax(0,1fr)_48px] items-center gap-3"><span>{DEVICE[x.key] ?? "Other"}</span><Track pct={share(x.count)} /><b className="text-right font-semibold tabular">{share(x.count)}%</b></li>)}</ul>
        </section>
      )}
      {d && d.failing.length > 0 && (
        <section><h2 className="t-h2 mb-3 text-ink-900">Pages that failed in the last 24 hours</h2>
          <table className="kc-table w-full text-left"><thead><tr><th scope="col">Page</th><th scope="col" className="text-right">Times</th></tr></thead><tbody>{d.failing.slice(0, 10).map((f) => <tr key={f.key}><th scope="row" className="break-all">{f.key}</th><td className="text-right tabular">{f.count}</td></tr>)}</tbody></table>
        </section>
      )}
      {!d && <None>No visit figures yet.</None>}
    </div>
  );
}
