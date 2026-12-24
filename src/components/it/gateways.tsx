"use client";
import { SettingsHead } from "@/components/settings/kit";
import { AddGateway, PaymentGateways, type GatewayRow } from "@/components/settings/payment-gateways";
import { Notice, useAct } from "@/components/student/records";

/** The gateways as the IT coordinator works with them: add one, save its keys, test it. tabs: the parts of IT. */
export function ItGateways({ gateways, webhookBase, payer, tabs }: { gateways: GatewayRow[]; webhookBase: string; payer: string; tabs: React.ReactNode }) {
  const act = useAct();
  return (
    <div>
      <SettingsHead title="IT" actions={<AddGateway act={act} first={!gateways.length} />} />
      {tabs}
      <PaymentGateways act={act} gateways={gateways} webhookBase={webhookBase} payer={payer} keysOnly />
      <p className="mt-4">Online payment is turned on and off by the finance person. They are told when the keys of a gateway in use change.</p>
      <Notice said={act.said} onClose={act.hush} />
    </div>
  );
}
