"use client";
import { useActionState, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { acceptInvite, inviteMember, removeMember, saveDomains, saveMember, type TeamResult } from "@/app/console/team-actions";
import { ROLES } from "@/lib/console-roles";
import { inputCls, labelCls, btnPrimary, btnDanger } from "./ui";

// Forms of the console Team pages (1001). The database decides what is allowed; these only collect the answers.

const Req = () => <span data-req aria-hidden="true" className="text-cx-bad"> *</span>;

function Msg({ r }: { r: TeamResult }) {
  if (!r) return null;
  return <p role={r.ok ? "status" : "alert"} className={`text-[13px] ${r.ok ? "text-cx-text-2" : "text-cx-bad"}`}>{r.message}</p>;
}

function RolePicker({ value, onChange, canOwners }: { value: string[]; onChange: (v: string[]) => void; canOwners: boolean }) {
  return (
    <fieldset>
      <legend className={labelCls}>Roles<Req /></legend>
      <div className="grid gap-x-4 gap-y-1.5 sm:grid-cols-2">
        {ROLES.filter((r) => canOwners || r.code !== "owner" || value.includes("owner")).map((r) => (
          <label key={r.code} className="flex items-center gap-2 text-[13.5px] text-cx-text">
            <input type="checkbox" name="roles" value={r.code} checked={value.includes(r.code)} disabled={r.code === "owner" && !canOwners}
              onChange={(e) => onChange(e.target.checked ? [...value, r.code] : value.filter((x) => x !== r.code))} />
            {r.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

const sells = (roles: string[]) => roles.includes("sales") || roles.includes("csm");
const assigned = (roles: string[]) => roles.includes("csm") || roles.includes("onboarding");

export function InviteForm({ canOwners, targets, noDomains }: { canOwners: boolean; targets: { v: string; l: string }[]; noDomains: boolean }) {
  const [r, act, pending] = useActionState(inviteMember, null);
  const [roles, setRoles] = useState<string[]>([]);
  return (
    <form action={act} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <div><label className={labelCls} htmlFor="inv-name">Name<Req /></label><input id="inv-name" name="name" required maxLength={120} className={inputCls} /></div>
        <div><label className={labelCls} htmlFor="inv-email">Google or Microsoft email<Req /></label><input id="inv-email" name="email" type="email" required maxLength={200} className={inputCls} placeholder="name@company.com" /></div>
      </div>
      <RolePicker value={roles} onChange={setRoles} canOwners={canOwners} />
      {sells(roles) && (
        <div className="grid gap-3 sm:grid-cols-2">
          <div><label className={labelCls} htmlFor="inv-limit">Discount they can give without approval, %</label><input id="inv-limit" name="discount_limit" type="number" min={0} max={100} step="0.5" className={inputCls} placeholder="Rate card default" /></div>
          <div><label className={labelCls} htmlFor="inv-reg">Regions (states, comma-separated)</label><input id="inv-reg" name="regions" className={inputCls} placeholder="Rajasthan, Gujarat" /></div>
        </div>
      )}
      {assigned(roles) && (
        <div><label className={labelCls} htmlFor="inv-assign">Assigned institutions (hold Ctrl to pick several)</label>
          <select id="inv-assign" name="assign" multiple size={Math.min(6, Math.max(3, targets.length))} className={inputCls}>
            {targets.map((t) => <option key={t.v} value={t.v}>{t.l}</option>)}
          </select>
        </div>
      )}
      {noDomains && <p className="text-[12.5px] text-cx-muted">No company email domain is set yet, so any email can be invited.</p>}
      <div className="flex flex-wrap items-center gap-3"><button className={btnPrimary} disabled={pending || roles.length === 0}>Send invite</button><Msg r={r} /></div>
    </form>
  );
}

export function MemberForm({ id, name, roles: initial, limit, regions, canOwners, ownerLocked }: {
  id: number; name: string; roles: string[]; limit: number | null; regions: string[]; canOwners: boolean; ownerLocked: boolean;
}) {
  const [r, act, pending] = useActionState(saveMember, null);
  const [roles, setRoles] = useState<string[]>(initial);
  if (ownerLocked) return <p className="text-[13px] text-cx-muted">Only an Owner can change an Owner.</p>;
  return (
    <form action={act} className="space-y-3">
      <input type="hidden" name="id" value={id} />
      <div className="max-w-sm"><label className={labelCls} htmlFor="m-name">Name<Req /></label><input id="m-name" name="name" required defaultValue={name} maxLength={120} className={inputCls} /></div>
      <RolePicker value={roles} onChange={setRoles} canOwners={canOwners} />
      {sells(roles) && (
        <div className="grid gap-3 sm:grid-cols-2">
          <div><label className={labelCls} htmlFor="m-limit">Discount they can give without approval, %</label><input id="m-limit" name="discount_limit" type="number" min={0} max={100} step="0.5" defaultValue={limit ?? ""} className={inputCls} placeholder="Rate card default" /></div>
          <div><label className={labelCls} htmlFor="m-reg">Regions (states, comma-separated)</label><input id="m-reg" name="regions" defaultValue={regions.join(", ")} className={inputCls} /></div>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3"><button className={btnPrimary} disabled={pending || roles.length === 0}>Save</button><Msg r={r} /></div>
    </form>
  );
}

export function RemoveForm({ id, name, takers, holds }: { id: number; name: string; takers: { id: number; name: string; roles: string }[]; holds: boolean }) {
  const [r, act, pending] = useActionState(removeMember, null);
  const [sure, setSure] = useState(false);
  return (
    <form action={act} className="space-y-3">
      <input type="hidden" name="id" value={id} />
      {holds && (
        <div className="max-w-sm"><label className={labelCls} htmlFor="rm-to">Who takes over their leads, quotes and institutions<Req /></label>
          <select id="rm-to" name="to" required defaultValue="" className={inputCls}>
            <option value="" disabled>Choose a person</option>
            {takers.map((t) => <option key={t.id} value={t.id}>{t.name} ({t.roles})</option>)}
          </select>
        </div>
      )}
      <div className="max-w-sm"><label className={labelCls} htmlFor="rm-note">Reason<Req /></label><input id="rm-note" name="note" required minLength={3} maxLength={500} className={inputCls} placeholder="Left the company" /></div>
      <label className="flex items-center gap-2 text-[13px] text-cx-text-2"><input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} />End {name}&apos;s access and sign-ins now</label>
      <div className="flex flex-wrap items-center gap-3"><button className={btnDanger} disabled={pending || !sure}>Remove access</button><Msg r={r} /></div>
    </form>
  );
}

export function DomainsForm({ domains, editable }: { domains: string[]; editable: boolean }) {
  const [r, act, pending] = useActionState(saveDomains, null);
  return (
    <form action={act} className="space-y-3">
      <div className="max-w-md"><label className={labelCls} htmlFor="dom">Company email domains (one per line)</label>
        <textarea id="dom" name="domains" rows={3} defaultValue={domains.join("\n")} disabled={!editable} className={inputCls} placeholder="anantya.in" /></div>
      {editable ? <div className="flex flex-wrap items-center gap-3"><button className={btnPrimary} disabled={pending}>Save domains</button><Msg r={r} /></div>
        : <p className="text-[12.5px] text-cx-muted">Only an Owner changes the allowed domains.</p>}
    </form>
  );
}

export function AcceptInvite({ id }: { id: number }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  return (
    <div className="mt-6 space-y-2">
      <button type="button" disabled={busy} onClick={() => start(async () => {
        const r = await acceptInvite(id);
        if (!r.ok) { setErr(r.error ?? "That did not go through."); return; }
        router.refresh();
      })} className="flex h-10 w-full items-center justify-center rounded-md bg-cx-text text-[14px] font-medium text-white transition-colors hover:bg-black disabled:opacity-50">
        Accept and continue
      </button>
      {err && <p role="alert" className="text-[13px] text-cx-bad">{err}</p>}
      <a href="/auth/signout" className="block text-center text-[13px] text-cx-link hover:underline">This isn&apos;t me: sign out</a>
    </div>
  );
}
