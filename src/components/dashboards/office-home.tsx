// Office Home on the new UI (Astryx, themed with the CampusTwin kit). Same content as the old
// OfficeDashboard; only the UI is new. Semrush-style: soft page, white cards with a clear head.
import { Suspense } from "react";
import { Card } from "@astryxdesign/core/Card";
import { Button } from "@astryxdesign/core/Button";
import Link from "@/components/ui/hover-link";
import { getCurrentYear, type Session } from "@/lib/session";
import { getT } from "@/i18n/server";
import { fmtDate } from "@/i18n/format";
import { createClient } from "@/lib/supabase/server";
import { getOfficeStats } from "@/lib/data/dashboard";
import { getTodo } from "@/lib/data/todo";
import { getAnnouncements } from "@/lib/data/announcements";
import { getFleetSummary } from "@/lib/data/transport";
import { transportOn } from "@/lib/transport-on";

type OfficeDay = { collected_today: number; receipts_today: number; enquiries: Record<string, number>; follow_ups_due: number;
  certificates_month: number; visitors_today: number; visitors_inside: number; id_cards_to_print: number };
const inr = (n: number) => `₹${Math.round(Number(n)).toLocaleString("en-IN")}`;

// A white card with a head line (title left, one link right) and its body.
function Panel({ title, action, children }: { title: string; action?: { href: string; label: string }; children: React.ReactNode }) {
  return (
    <Card padding={0} elevation="low">
      <div className="flex items-center justify-between border-b border-[var(--ct-line)] px-5 py-3.5">
        <h2 className="text-[15px] font-semibold">{title}</h2>
        {action && <Link href={action.href} className="text-[13px] font-medium text-[var(--ct-muted)] hover:text-[var(--ct-text)]">{action.label} →</Link>}
      </div>
      {children}
    </Card>
  );
}

// One figure in the Today card: small label, big number, quiet note; the whole cell opens its page.
function Figure({ href, label, value, note, tone }: { href: string; label: string; value: React.ReactNode; note?: string; tone?: "warn" }) {
  return (
    <Link href={href} className="group flex-1 px-5 py-4 transition-colors hover:bg-[var(--ct-sunk)]">
      <div className="text-[13px] text-[var(--ct-muted)]">{label}</div>
      <div className="mt-1.5 font-[family-name:var(--ct-title)] text-[28px] font-semibold leading-none tracking-[-0.01em]">{value}</div>
      {note && <div className={tone === "warn" ? "mt-1.5 text-[12px] font-medium text-[var(--ct-warn)]" : "mt-1.5 text-[12px] text-[var(--ct-muted)]"}>{note}</div>}
    </Link>
  );
}

export async function OfficeHome({ session, lead }: { session: Session; lead?: React.ReactNode }) {
  const { t, locale } = await getT(session.school.edition);
  const higherEd = !!session.school.higherEd;
  const year = await getCurrentYear();
  const [s, todo, notices] = await Promise.all([
    year ? getOfficeStats(year.id) : Promise.resolve(null),
    getTodo(session),
    getAnnouncements(4),
  ]);
  const first = session.fullName.split(" ").slice(-1)[0];
  const today = new Intl.DateTimeFormat("en-IN", { weekday: "long", day: "numeric", month: "long", timeZone: "Asia/Kolkata" }).format(new Date());

  return (
    <div className="mx-auto flex max-w-[1240px] flex-col gap-5">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="ct-h1">{t("dashboard.hello", { name: first })}</h1>
          <p className="ct-sub mt-1">{today}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {!higherEd && <Button href="/dashboard/fees" label="Collect fees" variant="primary" />}
          <Button href="/dashboard/admissions" label="Admission enquiries" variant="secondary" />
          <Button href="/dashboard/announcements#new-notice" label={t("dashboard.ctaPostNotice")} variant="secondary" />
        </div>
      </header>
      {lead}

      {!higherEd && (
        <Suspense fallback={<Card padding={0} elevation="low"><div className="h-[104px]" /></Card>}>
          <TodayCard />
        </Suspense>
      )}

      <div className="grid items-start gap-5 lg:grid-cols-[1.4fr_1fr]">
        <Panel title={t("todo.title")}>
          {todo.length === 0 ? (
            <p className="px-5 py-5 text-[14px] text-[var(--ct-muted)]">{t("todo.none")}</p>
          ) : (
            <ul>
              {todo.map((i) => (
                <li key={i.key} className="border-b border-[var(--ct-line)] last:border-0">
                  <Link href={i.href} className="flex items-center gap-3 px-5 py-3 transition-colors hover:bg-[var(--ct-sunk)]">
                    <span className="min-w-9 font-[family-name:var(--ct-title)] text-[18px] font-semibold tabular-nums">{i.count.toLocaleString("en-IN")}</span>
                    <span className="flex-1 text-[14px]">{t(`todo.${i.key}`)}</span>
                    <span aria-hidden className="text-[var(--ct-faint)]">→</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="This year">
          <dl className="divide-y divide-[var(--ct-line)]">
            {[
              { k: t("common.students"), v: s?.students ?? "—", href: "/dashboard/students" },
              ...(!higherEd ? [{ k: t("roles.staff"), v: s?.staff ?? "—", href: "/dashboard/staff" }] : []),
              { k: t("nav.allotments"), v: s?.allotments ?? "—", href: "/dashboard/allotments" },
              higherEd
                ? { k: t("marks.released"), v: `${s?.released ?? 0} · ${s?.draft ?? 0} ${t("marks.draft").toLowerCase()}`, href: "/dashboard/marks" }
                : { k: t("nav.reportCards"), v: "Print", href: "/dashboard/report-cards" },
            ].map((r) => (
              <Link key={r.k} href={r.href} className="flex items-center justify-between px-5 py-3 transition-colors hover:bg-[var(--ct-sunk)]">
                <dt className="text-[14px] text-[var(--ct-text-2)]">{r.k}</dt>
                <dd className="text-[15px] font-semibold tabular-nums">{typeof r.v === "number" ? r.v.toLocaleString("en-IN") : r.v}</dd>
              </Link>
            ))}
          </dl>
        </Panel>
      </div>

      <Suspense fallback={null}><BusesCard /></Suspense>

      <div className="grid items-start gap-5 lg:grid-cols-2">
        <Panel title={t("announce.title")} action={{ href: "/dashboard/announcements", label: "All notices" }}>
          {notices.length === 0 ? <p className="px-5 py-5 text-[14px] text-[var(--ct-muted)]">{t("common.noData")}</p> : (
            <ul>
              {notices.map((a) => (
                <li key={a.id} className="border-b border-[var(--ct-line)] px-5 py-3 last:border-0">
                  <div className="text-[14px] font-medium">{a.title}</div>
                  <div className="mt-0.5 line-clamp-1 text-[13px] text-[var(--ct-muted)]">{a.body}</div>
                  <div className="mt-1 text-[12px] text-[var(--ct-faint)]">{fmtDate(locale, a.published_at)}</div>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Suspense fallback={null}><EventsCard locale={locale} title={t("announce.events")} empty={t("common.noData")} /></Suspense>
      </div>
    </div>
  );
}

// Today's office numbers in one card, four cells split by thin lines.
async function TodayCard() {
  const supabase = await createClient();
  const { data } = await supabase.rpc("office_today" as never);
  const d = data as unknown as OfficeDay | null;
  if (!d) return null;
  const open = Object.values(d.enquiries ?? {}).reduce((a, b) => a + Number(b), 0);
  return (
    <Card padding={0} elevation="low">
      <div className="flex flex-col divide-y divide-[var(--ct-line)] sm:flex-row sm:divide-x sm:divide-y-0">
        <Figure href="/dashboard/fees?view=dayend" label="Fees collected today" value={inr(d.collected_today)} note={`${d.receipts_today} receipt${d.receipts_today === 1 ? "" : "s"}`} />
        <Figure href="/dashboard/admissions" label="Open enquiries" value={open} note={d.follow_ups_due ? `${d.follow_ups_due} follow-up${d.follow_ups_due === 1 ? "" : "s"} due` : undefined} tone={d.follow_ups_due ? "warn" : undefined} />
        <Figure href="/dashboard/front-desk" label="Visitors today" value={d.visitors_today} note={d.visitors_inside ? `${d.visitors_inside} still inside` : undefined} />
        <Figure href="/dashboard/students" label="ID cards to print" value={d.id_cards_to_print} note={`${d.certificates_month} certificate${d.certificates_month === 1 ? "" : "s"} this month`} tone={d.id_cards_to_print ? "warn" : undefined} />
      </div>
    </Card>
  );
}

// Buses on the road now; hidden until the office sets transport up.
async function BusesCard() {
  if (!(await transportOn())) return null;
  const f = await getFleetSummary();
  if (!f.buses) return null;
  return (
    <Card padding={0} elevation="low">
      <div className="flex flex-col divide-y divide-[var(--ct-line)] sm:flex-row sm:divide-x sm:divide-y-0">
        <Figure href="/dashboard/transport" label="Buses running" value={f.running} note={`of ${f.buses}`} />
        <Figure href="/dashboard/transport" label="Riders" value={f.riders.toLocaleString("en-IN")} />
        <Figure href="/dashboard/transport" label="No signal" value={f.stale} note="Running but silent for over five minutes" tone={f.stale ? "warn" : undefined} />
      </div>
    </Card>
  );
}

async function EventsCard({ locale, title, empty }: { locale: Parameters<typeof fmtDate>[0]; title: string; empty: string }) {
  const supabase = await createClient();
  const today = new Date().toISOString().slice(0, 10);
  const [{ data: future }, { data: recent }] = await Promise.all([
    supabase.from("event").select("id, title, event_type, start_date").gte("start_date", today).order("start_date", { ascending: true }).limit(4),
    supabase.from("event").select("id, title, event_type, start_date").order("start_date", { ascending: false }).limit(4),
  ]);
  const rows = (future && future.length ? future : recent ?? []).slice(0, 4);
  return (
    <Panel title={title} action={{ href: "/dashboard/calendar", label: "Calendar" }}>
      {rows.length === 0 ? <p className="px-5 py-5 text-[14px] text-[var(--ct-muted)]">{empty}</p> : (
        <ul>
          {rows.map((e) => (
            <li key={e.id} className="flex items-center gap-4 border-b border-[var(--ct-line)] px-5 py-3 last:border-0">
              <span className="w-14 shrink-0 text-center leading-tight">
                <span className="block text-[11px] font-medium uppercase text-[var(--ct-crimson)]">{new Intl.DateTimeFormat("en-IN", { month: "short" }).format(new Date(e.start_date))}</span>
                <span className="block font-[family-name:var(--ct-title)] text-[20px] font-semibold">{new Date(e.start_date).getDate()}</span>
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14px] font-medium">{e.title}</span>
                <span className="block text-[12px] capitalize text-[var(--ct-muted)]">{e.event_type} · {fmtDate(locale, e.start_date)}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
