"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { PortfolioView, type ViewItem } from "@/components/portfolio/portfolio-view";
import { portfolioFileLink, verifyItem } from "@/app/dashboard/portfolio/actions";
import { AskButton } from "@/components/student/ask-button";

// Opens a portfolio file through a short-lived link, after the database has checked who is asking.
export function FileLink({ itemId, name }: { itemId: number; name?: string | null }) {
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <span>
      <button className="text-[#0b57d0] hover:underline disabled:opacity-50" disabled={pending}
        onClick={() => start(async () => { const r = await portfolioFileLink(itemId); if (r.ok) window.open(r.url, "_blank", "noopener"); else setErr(r.error); })}>
        {name ? `Open ${name}` : "Open file"}
      </button>
      {err && <span className="ml-2 text-[12px] text-down">{err}</span>}
    </span>
  );
}

// Staff: verify (or un-verify) an item they can see.
export function VerifyControl({ itemId, verified }: { itemId: number; verified: boolean }) {
  const router = useRouter();
  const [note, setNote] = useState("");
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const verify = () => start(async () => { const r = await verifyItem(itemId, true, note); setMsg(r.ok ? { ok: true, text: r.message ?? "Saved." } : { ok: false, text: r.error }); if (r.ok) { setOpen(false); router.refresh(); } });
  return (
    <div className="flex flex-wrap items-center gap-2 text-[13px]">
      {verified ? <AskButton size={28} kind="danger" icon="trash" label="Remove verification" ask="Remove the verification?" confirm="Remove" disabled={pending} act={() => verifyItem(itemId, false, note)} after={(r) => setMsg({ ok: true, text: r?.message ?? "Saved." })} />
        : open ? (<>
          <Input className="h-8 w-64" placeholder="What you checked (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
          <Button size="sm" disabled={pending} onClick={verify}>Verify</Button>
          <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
        </>) : <Button size="sm" variant="subtle" onClick={() => setOpen(true)}>Verify</Button>}
      {msg && <span className={msg.ok ? "text-up" : "text-down"}>{msg.text}</span>}
    </div>
  );
}

// A read-only portfolio with file links (and, for staff, verification), in one client island.
export function PortfolioReadOnly({ items, canVerify, empty }: { items: ViewItem[]; canVerify: boolean; empty?: string }) {
  return (
    <PortfolioView items={items} empty={empty}
      fileSlot={(it) => <FileLink itemId={it.id} name={it.file_name} />}
      actionSlot={canVerify ? (it) => (it.visibility !== "private" ? <VerifyControl itemId={it.id} verified={it.verified} /> : null) : undefined} />
  );
}

export function PrintButton() {
  return <Button size="sm" variant="subtle" className="print:hidden" onClick={() => window.print()}>Print or save as PDF</Button>;
}
