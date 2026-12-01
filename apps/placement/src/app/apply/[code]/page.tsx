import { notFound } from "next/navigation";
import { serviceClient } from "@/lib/service";
import { fmtDate } from "@/lib/format";
import { DRIVE_KIND, JOB_KIND, WORK_MODE, ctcText, istShort } from "@/lib/drive";
import { inputCls, labelCls, btnPrimary } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { registerOutside } from "./actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Placement drive", robots: { index: false } };

type Pub = { institution: string; title: string; company: string; website: string | null; kind: string; starts_on: string | null; ends_on: string | null; venue: string | null;
  deadline: string | null; status: string; instructions: string | null; open_registration: boolean;
  jobs: { title: string; kind: string; location: string | null; work_mode: string; ctc_min: number | null; ctc_max: number | null; stipend: number | null }[] };

// Public drive page (/apply/<code>), shown only when the office turned it on. The institution's own students apply after signing in
// (eligibility and deadlines are checked there); outside candidates can register only for an open pool or off-campus drive.
export default async function PublicDrive({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  if (!/^[a-z0-9]{6,16}$/.test(code)) notFound();
  const { data } = await serviceClient("plc").rpc("public_drive", { p_code: code });
  const d = data as Pub | null;
  if (!d) notFound();
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex h-12 items-center bg-cx-bar px-4 text-white">
        <span className="text-[15px] font-semibold">{d.institution}</span>
        <span className="ml-2 text-[15px] text-white/70">Placement</span>
      </header>
      <main className="mx-auto w-full max-w-[720px] space-y-5 px-4 py-8">
        <div>
          <h1 className="text-[24px] font-semibold text-cx-text">{d.title}</h1>
          <p className="mt-1 text-[14px] text-cx-text-2">
            {d.company} · {DRIVE_KIND[d.kind]}{d.starts_on ? ` · ${fmtDate(d.starts_on)}${d.ends_on && d.ends_on !== d.starts_on ? ` to ${fmtDate(d.ends_on)}` : ""}` : ""}{d.venue ? ` · ${d.venue}` : ""}
          </p>
          {d.deadline && <p className="mt-1 text-[13.5px] text-cx-muted">Registration closes {istShort(d.deadline)} (India time)</p>}
          {d.website && <p className="mt-1 text-[13.5px]"><a href={d.website} className="text-cx-link hover:underline" target="_blank" rel="noopener nofollow">{d.website}</a></p>}
        </div>
        {d.jobs.length > 0 && (
          <ul className="divide-y divide-cx-line rounded-md border border-cx-line bg-cx-card">
            {d.jobs.map((j, i) => (
              <li key={i} className="px-4 py-3 text-[14px]"><span className="font-medium text-cx-text">{j.title}</span>
                <span className="text-cx-text-2"> · {JOB_KIND[j.kind]} · {ctcText(j)}{j.location ? ` · ${j.location}` : ""} · {WORK_MODE[j.work_mode]}</span></li>
            ))}
          </ul>
        )}
        {d.instructions && <p className="whitespace-pre-wrap text-[14px] leading-6 text-cx-text-2">{d.instructions}</p>}
        <div className="rounded-md border border-cx-line bg-cx-card px-4 py-3 text-[14px] text-cx-text-2">
          Students of {d.institution}: <a href="/login?next=/s/drives" className="font-medium text-cx-link hover:underline">sign in</a> and apply from Drives and jobs.
        </div>
        {d.open_registration && (
          <section className="rounded-md border border-cx-line bg-cx-card p-4">
            <h2 className="mb-3 text-[16px] font-semibold text-cx-text">Register from another college</h2>
            <ActionForm action={registerOutside} reset className="grid gap-3 sm:grid-cols-2">
              <input type="hidden" name="code" value={code} />
              <input type="text" name="website" tabIndex={-1} autoComplete="off" className="hidden" aria-hidden />
              <div><label className={labelCls}>Full name</label><input name="full_name" required maxLength={150} className={inputCls} /></div>
              <div><label className={labelCls}>Email</label><input name="email" type="email" required maxLength={254} className={inputCls} /></div>
              <div><label className={labelCls}>Phone</label><input name="phone" maxLength={20} className={inputCls} /></div>
              <div><label className={labelCls}>College</label><input name="college" required maxLength={200} className={inputCls} /></div>
              <div><label className={labelCls}>Programme</label><input name="programme" maxLength={120} className={inputCls} placeholder="B.Tech CSE" /></div>
              <div className="grid grid-cols-2 gap-3">
                <div><label className={labelCls}>Passing year</label><input name="batch_year" type="number" min={1990} max={2100} className={inputCls} /></div>
                <div><label className={labelCls}>CGPA</label><input name="cgpa" type="number" step="0.01" min={0} max={10} className={inputCls} /></div>
              </div>
              <label className="flex items-start gap-2 text-[13px] text-cx-text-2 sm:col-span-2"><input type="checkbox" name="consent" required className="mt-1" />
                I agree that {d.institution} keeps these details for this drive and shares them with {d.company} for recruitment.</label>
              <div className="sm:col-span-2"><Submit className={btnPrimary} pending="Registering">Register</Submit></div>
            </ActionForm>
          </section>
        )}
      </main>
    </div>
  );
}
