"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { setLink, attachAccount } from "./actions";

type Link = { key: string; name: string; description: string; other: string; other_name: string; other_subscribed: boolean; enabled: boolean; on: boolean; updated_at: string | null; updated_by: string | null };
type Offer = { id: string; name: string; products: string[] };
export type LinkPanel = { can_manage: boolean; account?: { id: string; name: string; orgs: number }; products?: string[]; links?: Link[]; offers?: Offer[] };

const PRODUCT_NAME: Record<string, string> = {
  campustwin: "CampusTwin", hr: "Eternity HR", finance: "Eternity Finance", desk: "Eternity Desk",
  alumni: "Eternity Alumni", placement: "Eternity Placement", ops: "Eternity Operations",
};
const day = (d: string | null) => (d ? new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }) : "");

export function Linked({ panel }: { panel: LinkPanel }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const run = (p: Promise<{ ok: true; message: string } | { ok: false; error: string }>) =>
    start(async () => { const r = await p; setMsg(r.ok ? { ok: true, text: r.message } : { ok: false, text: r.error }); if (r.ok) router.refresh(); });
  const links = panel.links ?? [];
  const offers = panel.offers ?? [];
  return (
    <div className="max-w-3xl space-y-4">
      {msg && <p role={msg.ok ? "status" : "alert"} className={msg.ok ? "text-[13.5px] text-up" : "text-[13.5px] text-down"}>{msg.text}</p>}
      <Card>
        <CardHeader title="Your institution" />
        <CardBody>
          <p className="text-[14px] text-ink-900">{panel.account?.name}</p>
          <p className="mt-1 text-[13px] text-ink-500">Products: {(panel.products ?? []).map((p) => PRODUCT_NAME[p] ?? p).join(", ") || "none"}</p>
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="Links" />
        {links.length === 0 ? (
          <CardBody><p className="text-[13.5px] text-ink-500">No product links are available yet. They appear here as they are released.</p></CardBody>
        ) : (
          <ul className="divide-y divide-hair">
            {links.map((l) => (
              <li key={l.key} className="flex flex-wrap items-start justify-between gap-3 px-4 py-3">
                <div className="min-w-0 max-w-xl">
                  <p className="text-[14px] font-medium text-ink-900">{l.name}</p>
                  {l.description && <p className="mt-0.5 text-[13px] text-ink-500">{l.description}</p>}
                  <p className="mt-1 text-[12px] text-ink-500">With {l.other_name}{l.updated_by ? ` · changed by ${l.updated_by} on ${day(l.updated_at)}` : ""}</p>
                </div>
                <div className="flex items-center gap-3">
                  <span className={l.on ? "text-[13px] font-medium text-up" : "text-[13px] text-ink-500"}>{l.on ? "On" : l.enabled ? "Waiting" : "Off"}</span>
                  {l.enabled || l.other_subscribed ? (
                    <Button size="sm" variant="subtle" disabled={busy} onClick={() => run(setLink(l.key, !l.enabled))}>{l.enabled ? "Switch off" : "Switch on"}</Button>
                  ) : (
                    <span className="text-[12.5px] text-ink-500">Needs {l.other_name}</span>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
      {offers.length > 0 && (
        <Card>
          <CardHeader title="Join your other account" />
          <CardBody className="space-y-3">
            <p className="text-[13px] text-ink-500">You also run another Eternity account. Joining puts this institution in that account, so its products can be linked. Each product keeps its own data and settings.</p>
            <ul className="divide-y divide-hair">
              {offers.map((o) => (
                <li key={o.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                  <span className="min-w-0">
                    <span className="block text-[14px] font-medium text-ink-900">{o.name}</span>
                    <span className="block text-[12.5px] text-ink-500">{o.products.map((p) => PRODUCT_NAME[p] ?? p).join(", ") || "No products yet"}</span>
                  </span>
                  <Button size="sm" variant="subtle" disabled={busy} onClick={() => run(attachAccount(o.id))}>Join this account</Button>
                </li>
              ))}
            </ul>
          </CardBody>
        </Card>
      )}
    </div>
  );
}
