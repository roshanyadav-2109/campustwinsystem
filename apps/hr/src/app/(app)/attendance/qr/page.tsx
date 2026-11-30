import { headers } from "next/headers";
import { requireAdmin } from "@/lib/context";
import { qrSvg } from "@/lib/qr";
import { PageHeader, Section, Empty, inputCls, labelCls, btnPrimary, btnGhost } from "@/components/ui";
import { TimeTabs, ATTENDANCE_TABS } from "@/components/time-nav";
import { ActionForm, Submit } from "@/components/action-form";
import { addQrPoint, toggleQrPoint } from "../../time-actions";
import { Refresher } from "./refresher";

export const metadata = { title: "Gate codes" };

export default async function GateCodes() {
  const { db, org } = await requireAdmin();
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  const { data: points } = await db.from("qr_point").select("id, name, active").eq("org_id", org.id).order("name");

  const live = await Promise.all((points ?? []).filter((p) => p.active).map(async (p) => {
    const { data: code } = await db.rpc("qr_code", { p_org: org.id, p_point: p.id });
    const url = `${proto}://${host}/scan?o=${org.id}&p=${p.id}&c=${code}`;
    return { p, svg: code ? qrSvg(url, 260).svg : "" };
  }));

  return (
    <div>
      <PageHeader title="Gate codes" sub="A QR code for people to scan with their phone, at the gate or the staff room" />
      <TimeTabs items={ATTENDANCE_TABS} current="/attendance/qr" />
      <Refresher />
      <div className="mb-4 grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <Section title="Show on a screen">
          <p className="mb-4 max-w-[70ch] text-[13.5px] text-cx-text-2">
            Keep this page open on a screen at the gate. The code changes every five minutes, so a photo of it stops working soon after.
            Employees scan it with their phone camera, sign in if asked, and press one button to check in or out. A phone scan does not record anything until they press it.
          </p>
          {live.length ? (
            <div className="flex flex-wrap gap-6">
              {live.map(({ p, svg }) => (
                <figure key={p.id} className="space-y-2">
                  <div className="rounded-md border border-cx-line bg-white p-2" dangerouslySetInnerHTML={{ __html: svg }} />
                  <figcaption className="text-center text-[13.5px] font-medium text-cx-text">{p.name}</figcaption>
                </figure>
              ))}
            </div>
          ) : <Empty>No gate codes yet. Add one.</Empty>}
        </Section>
        <div className="space-y-4">
          <Section title="Add a gate code">
            <ActionForm action={addQrPoint} reset className="space-y-3">
              <div><label htmlFor="qn" className={labelCls}>Name</label><input id="qn" name="name" required maxLength={80} placeholder="Main gate" className={inputCls} /></div>
              <Submit className={btnPrimary} pending="Adding">Add</Submit>
            </ActionForm>
          </Section>
          {(points ?? []).length > 0 && (
            <Section title="All gate codes" flush>
              <ul className="divide-y divide-cx-line">
                {(points ?? []).map((p) => (
                  <li key={p.id} className="flex items-center justify-between px-5 py-2.5 text-[14px]">
                    <span className={p.active ? "text-cx-text" : "text-cx-muted"}>{p.name}{!p.active && " (off)"}</span>
                    <ActionForm action={toggleQrPoint}>
                      <input type="hidden" name="id" value={p.id} />
                      <input type="hidden" name="active" value={p.active ? "0" : "1"} />
                      <Submit className={btnGhost}>{p.active ? "Turn off" : "Turn on"}</Submit>
                    </ActionForm>
                  </li>
                ))}
              </ul>
            </Section>
          )}
        </div>
      </div>
    </div>
  );
}
