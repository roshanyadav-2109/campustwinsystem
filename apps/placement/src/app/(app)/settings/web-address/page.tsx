/* eslint-disable @typescript-eslint/no-explicit-any */
import { requireHead } from "@/lib/context";
import { Section, Status, inputCls, labelCls, btnPrimary, btnGhost, btnDanger } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { CNAME_TARGET } from "@/lib/custom-hosts";
import { refreshAddress } from "@/lib/web-address";
import { saveAddress, removeAddress, chooseAddress, checkAddress } from "./actions";

export const metadata = { title: "Web address" };

type View = {
  allowed: boolean; me_main: boolean; ours: string; main_admin: string | null;
  host: null | { id: number; hostname: string; status: "waiting" | "checking" | "live" | "failed"; use_own: boolean; in_use: boolean; error: string | null };
};
const STATUS = {
  waiting: { tone: "off", text: "Waiting for DNS" },
  checking: { tone: "warn", text: "Checking. The certificate is on its way." },
  live: { tone: "ok", text: "Live" },
  failed: { tone: "bad", text: "Problem" },
} as const;

// Placement on the organisation's own address (0901, placements.youruni.ac.in). The main admin adds it, IT adds one CNAME,
// Cloudflare issues the certificate, and the main admin chooses which address people use.
export default async function WebAddressPage() {
  const { db, org } = await requireHead();
  const get = async () => ((await (db as any).schema("public").rpc("web_address_get", { p_product: "placement", p_org: org.id })).data ?? null) as View | null;
  let v = await get();
  // for the main admin, an address that is not live yet is checked again each time the page opens
  if (v?.me_main && v.host && v.host.status !== "live") { await refreshAddress(v.host.id); v = await get(); }
  if (!v) return <p className="text-[13.5px] text-cx-muted">The web address is not available here.</p>;
  if (!v.allowed) return <p className="text-[13.5px] text-cx-muted">Own addresses are for colleges and universities.</p>;
  const h = v.host;
  const st = h ? STATUS[h.status] : null;
  return (
    <div className="space-y-4">
      {!v.me_main && <p className="text-[13px] text-cx-text-2">Only the main admin{v.main_admin ? `, ${v.main_admin},` : ""} can change the web address.</p>}

      <Section title="Your address">
        {h && st && (
          <div className="mb-4 space-y-1">
            <div className="text-[14px] font-medium text-cx-text">{h.hostname}</div>
            <Status tone={st.tone}>{st.text}</Status>
            {h.status === "failed" && h.error && <div className="text-[12.5px] text-cx-muted">{h.error}</div>}
            {h.status !== "live" && h.error === "not_ready" && <div className="text-[12.5px] text-cx-muted">Our side is still being set up. It is checked again each time you open this page.</div>}
          </div>
        )}
        {v.me_main && (
          <div className="flex flex-wrap items-end gap-2">
            <ActionForm action={saveAddress} className="flex flex-wrap items-end gap-2">
              <div>
                <label htmlFor="wa-host" className={labelCls}>{h ? "New address" : "Address"} <span className="text-cx-bad">*</span></label>
                <input id="wa-host" name="hostname" required placeholder="placements.youruni.ac.in" className={`${inputCls} w-72`} />
              </div>
              <Submit className={btnPrimary}>{h ? "Change" : "Save"}</Submit>
            </ActionForm>
            {h && h.status !== "live" && <ActionForm action={checkAddress}><Submit className={btnGhost} pending="Checking">Check now</Submit></ActionForm>}
            {h && <ActionForm action={removeAddress}><Submit className={btnDanger} pending="Removing">Remove</Submit></ActionForm>}
          </div>
        )}
      </Section>

      {h && h.status !== "live" && (
        <Section title="DNS record for your IT team">
          <table className="w-full max-w-2xl text-left text-[13px]">
            <thead className="text-cx-muted"><tr><th className="py-1 pr-4 font-medium">Type</th><th className="py-1 pr-4 font-medium">Name</th><th className="py-1 font-medium">Points to</th></tr></thead>
            <tbody className="font-mono text-cx-text"><tr><td className="py-1 pr-4">CNAME</td><td className="break-all py-1 pr-4">{h.hostname}</td><td className="break-all py-1">{CNAME_TARGET}</td></tr></tbody>
          </table>
          <p className="mt-2 text-[12.5px] text-cx-muted">DNS only (not proxied). It can take up to an hour. The certificate is made for you.</p>
        </Section>
      )}

      {h && (
        <Section title="Which address to use">
          <ActionForm action={chooseAddress} className="space-y-2">
            <label className="flex items-start gap-2 text-[13.5px] text-cx-text">
              <input type="radio" name="use" value="ours" defaultChecked={!h.use_own} disabled={!v.me_main} className="mt-1" />
              <span><span className="font-medium">Use our address</span><span className="block text-[12.5px] text-cx-muted">{v.ours}</span></span>
            </label>
            <label className="flex items-start gap-2 text-[13.5px] text-cx-text">
              <input type="radio" name="use" value="own" defaultChecked={h.use_own} disabled={!v.me_main} className="mt-1" />
              <span><span className="font-medium">Use your own address</span><span className="block text-[12.5px] text-cx-muted">{h.hostname}. Links use it. Our address keeps working.</span></span>
            </label>
            {h.use_own && !h.in_use && <p className="text-[12.5px] text-cx-text-2">Waiting for your address to go live. People use ours until then.</p>}
            {v.me_main && <Submit className={btnPrimary}>Save</Submit>}
          </ActionForm>
        </Section>
      )}
    </div>
  );
}
