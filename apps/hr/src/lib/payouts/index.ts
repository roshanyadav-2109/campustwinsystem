import type { Adapter, ProviderId } from "./types.ts";
import { razorpayx } from "./razorpayx.ts";
import { cashfree } from "./cashfree.ts";
import { payu } from "./payu.ts";
import { decentro } from "./decentro.ts";

// Providers whose public API documentation was read for this build. Not integrated, and why:
//   Easebuzz (Wire): no public payout API reference could be found (only marketing pages), so nothing is guessed.
//   Paytm Payouts: needs a merchant-specific signed checksum scheme and gated docs; not integrated.
export const ADAPTERS: Record<ProviderId, Adapter> = { razorpayx, cashfree, payu, decentro };
export const PROVIDER_IDS = Object.keys(ADAPTERS) as ProviderId[];
export const adapterFor = (id: string): Adapter | null => ((PROVIDER_IDS as string[]).includes(id) ? ADAPTERS[id as ProviderId] : null);
export type { Adapter, ProviderId, Creds, PayItem, Outcome, WebhookEvent, Fetcher, PayStatus, FieldDef } from "./types.ts";
