import { fmtWhen } from "@/lib/format";
import Link from "next/link";
import { notFound } from "next/navigation";
import { APP_STATUS, CODE_RE, portalRpc, portalToken, type PortalMe, type PortalPublic } from "@/lib/portal";
import { PortalFrame } from "./portal-frame";
import { SignIn } from "./sign-in";
import { signOut } from "./actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Apply", robots: { index: false } };

const card = "rounded-[10px] border border-cx-line bg-cx-card";

// The applicant portal's home: sign in with a one-time code, then the person's applications and the forms open now.
export default async function Apply({ params, searchParams }: { params: Promise<{ code: string }>; searchParams: Promise<{ sent?: string }> }) {
  const { code } = await params;
  if (!CODE_RE.test(code)) notFound();
  const sent = (await searchParams).sent;
  const { data: pub } = await portalRpc<PortalPublic>("portal_public", { p_code: code });
  if (!pub) notFound();
  const token = await portalToken();
  const me = token ? (await portalRpc<PortalMe>("portal_me", { p_code: code, p_token: token })).data : null;
  const contact = [pub.contact_email, pub.phone].filter(Boolean).join(", ") || null;

  if (!me) {
    return (
      <PortalFrame name={pub.name}>
        <h1 className="text-[24px] font-semibold leading-8 text-cx-text">Apply for admission</h1>
        <p className="mt-1 text-[14px] text-cx-text-2">Sign in with your email to start an application, continue one you saved, or see where yours is.</p>
        <div className="mt-6 grid items-start gap-4 md:grid-cols-[minmax(0,1fr)_300px]">
          <div className={`${card} p-6`}><SignIn code={code} contact={contact} /></div>
          <div className={`${card} p-5`}>
            <h2 className="text-[14px] font-semibold text-cx-text">Open now</h2>
            {pub.forms.length ? (
              <ul className="mt-2 space-y-3 text-[13.5px]">
                {pub.forms.map((f) => (
                  <li key={f.id}><p className="font-medium text-cx-text">{f.name}</p>
                    <p className="text-cx-muted">{f.programmes.map((p) => p.name).join(", ")}</p>
                    {f.closes_on && <p className="text-[12.5px] text-cx-faint">Closes {f.closes_on}</p>}</li>
                ))}
              </ul>
            ) : <p className="mt-2 text-[13.5px] text-cx-muted">No application form is open at the moment.</p>}
          </div>
        </div>
      </PortalFrame>
    );
  }

  const started = new Set(me.applications.map((a) => a.form_id));
  return (
    <PortalFrame name={pub.name} signOut={
      <form action={signOut}><input type="hidden" name="code" value={code} /><button className="rounded-md px-2 py-1 text-[13px] text-cx-text-2 hover:bg-cx-raised">Sign out</button></form>
    }>
      {sent && <p role="status" className="mb-4 rounded-md border border-cx-line bg-cx-card px-4 py-3 text-[14px] text-cx-text">Your application {sent} has been sent. The admissions office will check it; you can follow it here.</p>}
      <h1 className="text-[22px] font-semibold text-cx-text">Your applications</h1>
      <p className="mt-1 text-[13.5px] text-cx-muted">Signed in as {me.email}</p>
      <div className={`${card} mt-4 divide-y divide-cx-line`}>
        {me.applications.length ? me.applications.map((a) => (
          <div key={a.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
            <div className="min-w-0">
              <p className="text-[14px] font-medium text-cx-text">{a.form}{a.app_no ? ` · ${a.app_no}` : ""}</p>
              <p className="text-[13px] text-cx-text-2">{APP_STATUS[a.status] ?? a.status}{a.programme ? ` · ${a.programme}` : ""}</p>
              {a.review_note && <p className="mt-1 text-[13px] text-cx-bad">{a.review_note}</p>}
              {a.status !== "draft" && a.status !== "withdrawn" && a.status !== "rejected" && (
                <p className="mt-0.5 text-[12.5px] text-cx-muted">
                  {a.fee_status === "paid" ? "Fee paid" : a.fee_status === "waived" ? "Fee waived" : a.fee_due ? `Fee ₹${a.fee_due.toLocaleString("en-IN")} to pay` : "No fee"}
                  {" · "}Documents: {a.docs_ok ? "all approved" : a.docs_returned ? `${a.docs_returned} returned` : "being checked"}
                </p>
              )}
            </div>
            <Link href={`/apply/${code}/form/${a.form_id}`} className="rounded-md border border-cx-line-strong px-3 py-1.5 text-[13px] font-medium text-cx-text hover:bg-cx-raised">
              {a.status === "draft" || a.status === "returned" ? "Continue" : "View"}
            </Link>
          </div>
        )) : <p className="px-5 py-6 text-[13.5px] text-cx-muted">You have not started an application yet.</p>}
      </div>
      {pub.forms.some((f) => !started.has(f.id)) && (
        <>
          <h2 className="mt-8 text-[16px] font-semibold text-cx-text">Start an application</h2>
          <div className={`${card} mt-3 divide-y divide-cx-line`}>
            {pub.forms.filter((f) => !started.has(f.id)).map((f) => (
              <div key={f.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                <div className="min-w-0"><p className="text-[14px] font-medium text-cx-text">{f.name}</p><p className="text-[13px] text-cx-muted">{f.programmes.map((p) => p.name).join(", ")}</p></div>
                <Link href={`/apply/${code}/form/${f.id}`} className="rounded-md bg-cx-text px-3 py-1.5 text-[13px] font-medium text-white hover:bg-black">Start</Link>
              </div>
            ))}
          </div>
        </>
      )}
      <UpcomingEvents code={code} />
    </PortalFrame>
  );
}

// Upcoming events the applicant can register for (1055)
async function UpcomingEvents({ code }: { code: string }) {
  const { data } = await portalRpc<{ slug: string; title: string; kind: string; starts_at: string }[]>("events_upcoming", { p_code: code });
  const list = (data ?? []).slice(0, 6);
  if (!list.length) return null;
  return (
    <>
      <h2 className="mt-8 text-[16px] font-semibold text-cx-text">Webinars and campus visits</h2>
      <div className="mt-3 divide-y divide-cx-line rounded-[10px] border border-cx-line bg-cx-card">
        {list.map((e) => (
          <div key={e.slug} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
            <div className="min-w-0"><p className="text-[14px] font-medium text-cx-text">{e.title}</p><p className="text-[13px] text-cx-muted">{fmtWhen(e.starts_at)}</p></div>
            <Link href={`/event/${code}/${e.slug}`} className="rounded-md border border-cx-line-strong px-3 py-1.5 text-[13px] font-medium text-cx-text hover:bg-cx-raised">Register</Link>
          </div>
        ))}
      </div>
    </>
  );
}
