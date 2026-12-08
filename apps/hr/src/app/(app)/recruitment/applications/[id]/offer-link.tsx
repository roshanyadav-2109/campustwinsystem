"use client";
import { useState } from "react";
import { createOfferLink, revokeOfferLinks } from "../../extras-actions";
import { ActionForm, Submit } from "@/components/action-form";
import { btnGhost, btnQuiet, inputCls, labelCls } from "@/components/ui";

// HR makes a private link the candidate opens to read the offer and answer it. The link is shown
// once, here; send it yourself. A new link ends the old one.
export function OfferLink({ offerId }: { offerId: number }) {
  const [days, setDays] = useState(7);
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  async function make() {
    setBusy(true); setError(null); setCopied(false);
    const r = await createOfferLink(offerId, days);
    setBusy(false);
    if ("error" in r) return setError(r.error);
    setLink(r.link);
  }
  async function copy() {
    if (!link) return;
    try { await navigator.clipboard.writeText(link); setCopied(true); } catch { setError("Copy it by hand: select the address and press Ctrl+C."); }
  }

  return (
    <div className="mt-3 rounded-md border border-cx-line bg-cx-raised p-3 text-[13px]">
      <p className="font-medium text-cx-text">Candidate link</p>
      <p className="mt-0.5 text-cx-muted">The candidate opens it to read the letter and accept or decline by typing their name. It stops working after the answer or the date below.</p>
      <div className="mt-2 flex flex-wrap items-end gap-2">
        <div className="w-28"><label htmlFor={`ol-d-${offerId}`} className={labelCls}>Valid days</label>
          <input id={`ol-d-${offerId}`} type="number" min={1} max={30} value={days} onChange={(e) => setDays(Number(e.target.value))} className={inputCls} /></div>
        <button type="button" disabled={busy} onClick={make} className={btnGhost}>{busy ? "Making" : link ? "Make a new link" : "Make a link"}</button>
        <ActionForm action={revokeOfferLinks} className="inline"><input type="hidden" name="id" value={offerId} /><Submit className={btnQuiet} pending="Ending">End all links</Submit></ActionForm>
      </div>
      {link && (
        <div className="mt-2">
          <input required readOnly value={link} onFocus={(e) => e.currentTarget.select()} aria-label="Candidate link" className={inputCls} />
          <p className="mt-1 text-cx-muted">Shown only now. <button type="button" onClick={copy} className="text-cx-link underline">{copied ? "Copied" : "Copy"}</button></p>
        </div>
      )}
      {error && <p role="alert" className="mt-2 text-cx-bad">{error}</p>}
    </div>
  );
}
