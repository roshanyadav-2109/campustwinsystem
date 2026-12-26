"use client";
// Grievances of a student or parent (0905): one table, and the form in the side panel. The private link of a grievance sent
// without a name is shown once, on the page itself, so closing the panel cannot lose it.
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { PageHead } from "@/ui/parts";
import { Icon, Sign } from "@/ui/kit";
import { None, PanelButton, Records, useClosePanel } from "@/components/student/record-list";
import { AskPanel, type AskType } from "@/components/student/ask-form";
import { fileGrievance } from "@/app/dashboard/grievances/actions";

type Row = { ref: string; name: string; type: string; label: string; sent: string; changed: string };
type Private = { ref?: string; link: string };

export function GrievanceHome({ types, first, closed, kids, rows }: { types: AskType[]; first: number | null; closed: boolean; kids: { id: number; name: string }[] | null; rows: Row[] }) {
  const [priv, setPriv] = useState<Private | null>(null);
  const act = (l: string) => l === "Moved up" || l === "Waiting on you";
  return (
    <div>
      <PageHead title="Grievance">
        {!closed && <PanelButton label="Raise a grievance" icon="plus" startOpen={!!first}><Ask types={types} first={first} kids={kids} onLink={setPriv} /></PanelButton>}
      </PageHead>
      {priv && <PrivateLink number={priv.ref} link={priv.link} />}
      {closed && <div className="mb-4"><None>Grievances cannot be sent just now. Please try again later.</None></div>}
      <Records art="no-requests" label="My grievances" none="No grievances yet. One sent without your name is not listed here: follow it with its private link."
        columns={[{ label: "Grievance" }, { label: "About", width: "20%" }, { label: "Number", width: "14%", wide: true }, { label: "Sent", width: "13%" }, { label: "Last change", width: "13%", wide: true }, { label: "Status", width: "16%" }]}
        rows={rows.map((r) => ({
          id: r.ref, name: r.name, href: `/dashboard/grievances/${encodeURIComponent(r.ref)}`,
          cells: [r.name, r.type, r.ref, r.sent, r.changed, act(r.label) ? <span key="s" className="kc-word"><Icon name="warning-circle" size={18} />{r.label}</span>
            : r.label === "Resolved" ? <span key="s" className="kc-word"><Sign kind="ok" size={18} />{r.label}</span> : r.label],
        }))} />
    </div>
  );
}

function Ask({ onLink, ...rest }: { types: AskType[]; first: number | null; kids: { id: number; name: string }[] | null; onLink: (p: Private) => void }) {
  const close = useClosePanel();
  return <AskPanel {...rest} grievance action={fileGrievance} onLink={(p) => { onLink(p); close(); }} />;
}

/** Shown once after a grievance sent without a name: the only way to follow it. */
function PrivateLink({ number, link }: { number?: string; link: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <section role="status" className="mb-6 space-y-3 rounded-[8px] bg-panel px-5 py-4 text-[14px] text-ink-900">
      <p className="kc-fine font-semibold"><Sign kind="ok" size={18} />Sent without your name{number ? `. Number ${number}` : ""}</p>
      <p>Save this private link now. It is shown only once and is the only way to follow the grievance, reply or add documents. Anyone who has it can read the case.</p>
      <p className="break-all rounded-[8px] bg-white px-4 py-3">{link}</p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" className="bg-white" variant="subtle" onClick={() => { void navigator.clipboard?.writeText(link).then(() => setCopied(true), () => setCopied(false)); }}>{copied ? "Copied" : "Copy link"}</Button>
        <a href={link} target="_blank" rel="noreferrer noopener" className="kc-btn kc-btn-subtle kc-btn-md bg-white">Open it</a>
      </div>
    </section>
  );
}
