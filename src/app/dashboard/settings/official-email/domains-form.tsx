"use client";
// The institution's own email endings: one row each, a field to add one. Every change saves the whole list (saveOfficialDomains).
import { useState } from "react";
import { Btn, IconBtn } from "@/ui/parts";
import { Field, Input } from "@/components/ui/field";
import { ConfirmDialog } from "@/ui/kit";
import { None } from "@/components/student/record-list";
import { Notice, useAct } from "@/components/student/records";
import { Problem } from "@/components/settings/kit";
import { saveOfficialDomains } from "./actions";

export function Domains({ domains, canEdit }: { domains: string[]; canEdit: boolean }) {
  const act = useAct();
  const [more, setMore] = useState("");
  const [asking, setAsking] = useState<string | null>(null);
  const save = async (list: string[]) => {
    const f = new FormData();
    f.set("domains", list.join("\n"));
    const r = await saveOfficialDomains(null, f);
    return { ok: !r.error, error: r.error };
  };
  const wanted = more.trim();
  return (
    <div>
      {domains.length === 0 ? <None>None added yet.</None> : (
        <ul className="grid gap-2">
          {domains.map((d) => (
            <li key={d} className="flex min-h-[52px] items-center gap-3 rounded-[8px] bg-[#f4f4f4] py-1.5 pl-[18px] pr-2 text-[14px] font-semibold">
              <span className="min-w-0 flex-1 truncate">{d}</span>
              {canEdit && <IconBtn icon="trash" label={`Remove ${d}`} disabled={act.pending} onClick={() => { act.setProblem(null); setAsking(d); }} />}
            </li>
          ))}
        </ul>
      )}
      {canEdit ? (
        <form className="mt-6 flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (wanted) act.run(() => save([...domains, wanted]), () => setMore(""), `${wanted} added`); }}>
          <div className="min-w-0 flex-1"><Field label="Add a domain, or a complete address if you use Gmail" htmlFor="domains"><Input id="domains" required value={more} onChange={(e) => setMore(e.target.value)} placeholder="college.edu or school@gmail.com" autoComplete="off" /></Field></div>
          <Btn kind="primary" type="submit" disabled={act.pending || !wanted}>{act.pending ? "Saving" : "Add"}</Btn>
        </form>
      ) : <p className="mt-5">Only the main admin or the IT coordinator can change this.</p>}
      {!asking && <Problem act={act} className="mt-3" />}
      <ConfirmDialog open={!!asking} onClose={() => { act.setProblem(null); setAsking(null); }} title={`Remove ${asking ?? ""}?`} confirm="Remove" busy={act.pending} error={act.problem}
        onConfirm={() => act.run(() => save(domains.filter((d) => d !== asking)), () => setAsking(null), `${asking} removed`)}>
        No new office login can be made with it, in any Eternity product.
      </ConfirmDialog>
      <p className="mt-4 text-[13px] text-[var(--ct-muted)]">Office logins such as office@college.edu must use one of these. No domain of your own? Add each office address in full, like school@gmail.com.{domains.length === 0 && " Until you add one, nobody new can be given an office role."}</p>
      <Notice said={act.said} onClose={act.hush} />
    </div>
  );
}
