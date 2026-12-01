import { CalendarFeed } from "@/components/calendar-feed";
import Link from "next/link";
import { requireStudent } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtDate } from "@/lib/format";
import { qrSvg } from "@/lib/rounds-qr";
import { APP_STATUS, RESULT_LABEL, ROUND_KIND, appTone, istShort } from "@/lib/drive";
import { PageHeader, Section, Empty, Status, linkCls, btnGhost, btnQuiet } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { withdrawApp } from "../drives/actions";

export const metadata = { title: "My applications" };
export const dynamic = "force-dynamic";

type Round = { id: number; seq: number; name: string; kind: string; mode: string; starts_at: string | null; ends_at: string | null; venue: string | null; status: string;
  link: string | null; assessment_url: string | null; result: string | null; slot: { starts_at: string; ends_at: string; link: string | null; panel: string | null } | null };
type App = { id: number; job: string; company: string; status: string; reason: string | null; applied_at: string; drive_id: number | null; drive: string; venue: string | null;
  checkin_code: string; rounds: Round[] };

// The student's applications: status, each round with time, venue or link, result, interview slot, and the venue check-in QR code.
export default async function MyApplications() {
  const c = await requireStudent();
  const { data } = await loose(c.db).rpc("my_applications", { p_org: c.org.id });
  const apps = (data ?? []) as App[];
  return (
    <div className="max-w-[960px] space-y-4">
      <PageHeader title="My applications" sub="Rounds, interview times and links. Show the QR code at the venue to check in.">
        <Link href="/s/drives" className={btnGhost}>Drives and jobs</Link>
        <a href={`/api/ics?org=${c.org.id}`} className={btnGhost}>Add to my calendar</a>
      </PageHeader>
      <CalendarFeed office={false} />
      {apps.length ? apps.map((a) => {
        const live = a.status === "registered" || a.status === "shortlisted";
        const inPerson = live && a.rounds.some((r) => r.mode === "in_person" && r.status === "scheduled");
        return (
          <Section key={a.id} title={`${a.job} · ${a.company}`} right={<Status tone={appTone(a.status)}>{APP_STATUS[a.status]}</Status>}>
            <div className="flex flex-wrap gap-6">
              <div className="min-w-[280px] flex-1 space-y-2 text-[13.5px]">
                <p className="text-cx-muted">Applied {fmtDate(a.applied_at.slice(0, 10))}{a.reason && !live ? ` · ${a.reason}` : ""}</p>
                {a.rounds.length ? (
                  <ol className="space-y-2">
                    {a.rounds.map((r) => (
                      <li key={r.id} className="rounded-md border border-cx-line px-3 py-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-medium text-cx-text">{r.seq}. {r.name} <span className="font-normal text-cx-muted">· {ROUND_KIND[r.kind]}</span></span>
                          {r.result && <span className="text-[12.5px]">{RESULT_LABEL[r.result]}</span>}
                        </div>
                        <div className="text-[12.5px] text-cx-text-2">
                          {r.slot ? <>Your interview: {istShort(r.slot.starts_at)}{r.slot.panel ? ` · ${r.slot.panel}` : ""}</> : r.starts_at ? istShort(r.starts_at) : "Time to be announced"}
                          {r.mode === "in_person" && (r.venue || a.venue) ? ` · ${r.venue ?? a.venue}` : ""}
                          {r.status === "done" ? " · done" : ""}
                        </div>
                        <div className="flex flex-wrap gap-3 text-[12.5px]">
                          {(r.slot?.link ?? r.link) && live && <a href={r.slot?.link ?? r.link!} className={linkCls} target="_blank" rel="noopener">Join the online round</a>}
                          {r.assessment_url && live && <a href={r.assessment_url} className={linkCls} target="_blank" rel="noopener">Open the online test</a>}
                        </div>
                      </li>
                    ))}
                  </ol>
                ) : <p className="text-cx-muted">{a.drive_id ? "Rounds will be announced here." : "The placement office will contact you."}</p>}
                {live && (
                  <ActionForm action={withdrawApp}><input type="hidden" name="id" value={a.id} /><Submit className={btnQuiet} pending="Withdrawing">Withdraw this application</Submit></ActionForm>
                )}
              </div>
              {inPerson && (
                <div className="text-center">
                  <div className="inline-block rounded-md border border-cx-line bg-white p-2" dangerouslySetInnerHTML={{ __html: qrSvg(a.checkin_code, 180) }} />
                  <p className="mt-1 font-mono text-[13px] tracking-wider text-cx-text">{a.checkin_code}</p>
                  <p className="text-[12px] text-cx-muted">Venue check-in</p>
                </div>
              )}
            </div>
          </Section>
        );
      }) : <Empty>You have not applied yet. <Link href="/s/drives" className={linkCls}>See open jobs</Link>.</Empty>}
    </div>
  );
}
