import { PAST_API, PROVIDER_LABEL } from "@/lib/gateways";
import { RELAY_ADDRESS } from "@/lib/gateway-relay";
import { Status, inputCls, labelCls, btnGhost, btnPrimary } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { saveHook } from "./instant-actions";
import { CopyButton, SyncNow } from "./instant-client";
import { WebhookSecret } from "./webhook-secret";

// 1077: one gateway's instant recording: the address to paste into the gateway's dashboard, the exact steps, when the last
// notice came, what to do with a payment that matches no student, and the last sync.
export type Hook = { gateway_id: number; token: string | null; post_unmatched: boolean; account_email: string | null; last_notice_at: string | null; last_notice_note: string | null;
  last_bad_at: string | null; last_bad_note: string | null; last_sync_at: string | null; last_sync_note: string | null };

const when = (v: string) => {
  const d = new Date(v), day = (x: Date) => x.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" });
  const time = d.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
  return day(d) === day(new Date()) ? time : `${d.toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" })}, ${time}`;
};

const STEPS: Record<string, string[]> = {
  razorpay: ["Make the webhook secret below.", "In the Razorpay Dashboard open Accounts and settings, then Webhooks, and press Add New Webhook.", "Paste the address as Webhook URL and the secret as Secret.",
    "Tick payment.captured, payment_link.paid and refund.processed, then Create."],
  cashfree: ["In the Cashfree Merchant Dashboard open Payment Gateway, then Developers, then Webhooks.", "Press Add Webhook Endpoint, paste the address and pick the latest version.",
    "Tick Success Payment and Refund, then Add Webhook. Cashfree signs with the secret key saved here; nothing else to copy."],
  payu: ["In the PayU Dashboard open Developers (or Settings), then Webhooks, and press Create Webhook.", "Type: Payments. Event: Successful. Paste the address, then Create.",
    "Press Create Webhook again with Event: Refund and the same address."],
  easebuzz: ["In the Easebuzz Dashboard open the webhook settings (ask Easebuzz support if you do not see them).", "Paste the address as the transaction webhook and as the refund webhook.",
    "Easebuzz signs with the salt saved here; nothing else to copy."],
  ccavenue: ["In the CCAvenue merchant account (MARS) open Settings, then Dynamic Event Notifications.", "Add the address for Order Status (one address for all events).",
    `Ask CCAvenue to register the server address ${RELAY_ADDRESS}: each notice is confirmed with CCAvenue from it. Until then payments wait in To review.`],
  hdfc: ["Make the webhook password below.", "In the HDFC SmartGateway dashboard open Payments, then Settings, then Webhooks.", "Paste the address. User name: eternity. Password: the one made here.",
    "Tick ORDER_SUCCEEDED and ORDER_REFUNDED, then save."],
  test: ["Make the webhook secret below.", "Send a JSON notice to the address with the header X-Eternity-Signature: the HMAC-SHA256 of the body with the secret, in hex.",
    "Fields: id, amount, name, email, phone, notes. No money moves."],
};

export function InstantRecording({ gateway, hook, host, keys, ready }: { gateway: { id: number; provider: string; hints: Record<string, string> }; hook: Hook | undefined; host: string; keys: boolean; ready: boolean }) {
  if (!hook || !STEPS[gateway.provider]) return null;   // no notice is read from this gateway: nothing to set up
  const name = PROVIDER_LABEL[gateway.provider] ?? gateway.provider;
  const address = hook.token ? `https://${host}/api/gateways/${hook.token}/notify` : null;
  const on = !!hook.last_notice_at;
  const refused = hook.last_bad_at && (!hook.last_notice_at || hook.last_bad_at > hook.last_notice_at);
  return (
    <div className="mt-5 border-t border-cx-line pt-4">
      <p className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <Status tone={on ? "ok" : "off"}>{on ? `Instant recording: on (last notice ${when(hook.last_notice_at!)})` : `Instant recording: off: add the webhook address in your ${name} dashboard`}</Status>
        {refused && <Status tone="warn">{hook.last_bad_note ?? "A notice was refused"} ({when(hook.last_bad_at!)})</Status>}
      </p>
      {keys && address && (
        <details className="mt-3" open={!on && ready}>
          <summary className="cursor-pointer text-[13px] font-medium text-cx-text">Webhook address and steps</summary>
          <p className="mt-2 flex flex-wrap items-center gap-2 text-[12.5px]"><code className="break-all rounded-[4px] bg-cx-raised px-2 py-1.5">{address}</code><CopyButton text={address} /></p>
          <ol className="mt-2 list-decimal space-y-1 pl-5 text-[12.5px] leading-5 text-cx-text-2">{(STEPS[gateway.provider] ?? []).map((s) => <li key={s}>{s}</li>)}</ol>
          {["razorpay", "hdfc", "test"].includes(gateway.provider) && (
            <WebhookSecret id={gateway.id} saved={!!gateway.hints.webhook_secret} hint={gateway.hints.webhook_secret} name={name} what={gateway.provider === "hdfc" ? "Webhook password" : "Webhook secret"} />
          )}
        </details>
      )}
      {keys && (
        <ActionForm action={saveHook} className="mt-3 grid gap-2">
          <input type="hidden" name="id" value={gateway.id} />
          {gateway.provider === "easebuzz" && <div><label className={labelCls} htmlFor={`h-${gateway.id}-e`}>Easebuzz account email (for syncing)</label><input id={`h-${gateway.id}-e`} name="email" type="email" defaultValue={hook.account_email ?? ""} className={inputCls} /></div>}
          <label className="flex items-start gap-2 text-[13px]"><input type="checkbox" name="post_unmatched" defaultChecked={hook.post_unmatched} className="mt-0.5" /> Record payments that match no student at once, under Online fees, unmatched</label>
          <div><Submit className={hook.post_unmatched ? btnGhost : btnPrimary} pending="Saving">Save</Submit></div>
        </ActionForm>
      )}
      <p className="mt-3 text-[12.5px] text-cx-muted">
        {!PAST_API[gateway.provider] ? `${name} has no payment history to read, so there is no nightly check: fill any gap with its report under Import past payments.`
          : `Last sync: ${hook.last_sync_at ? when(hook.last_sync_at) : "not yet"}${hook.last_sync_note ? `. ${hook.last_sync_note}` : ""}${gateway.provider === "test" ? "" : ". Checked again every night."}`}
      </p>
      {keys && ready && PAST_API[gateway.provider] && <SyncNow gateway={gateway.id} />}
    </div>
  );
}
