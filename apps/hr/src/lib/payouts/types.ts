// Payout provider adapters. Each customer organisation connects ITS OWN account with one provider (bring your own keys); Eternity never
// holds money. Adapters are plain functions over an injected fetch so they can be tested with mocked responses and no real keys.
// No server-only imports in this folder: node loads it directly for the adapter test (scripts/test-0307-adapters.mjs).

export type ProviderId = "razorpayx" | "cashfree" | "payu" | "decentro";
export type PayStatus = "queued" | "processing" | "paid" | "failed" | "reversed";
export type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;

export type Creds = { provider: ProviderId; mode: "test" | "live"; config: Record<string, string>; secrets: Record<string, string> };

// One salary payment to send. Bank details are decrypted by the database for this call only and never stored by the adapters.
export type PayItem = { id: number; ref: string; name: string; account: string; ifsc: string; amount: number; mode: "NEFT" | "RTGS"; code: string; month: string };

// What the provider said. status 'queued' means "no definite answer, nothing is recorded; it is sent again safely under the same reference".
export type Outcome = { id: number; status: PayStatus; providerRef?: string; utr?: string; reason?: string };

export type WebhookEvent = { ref?: string; providerRef?: string; status?: PayStatus; utr?: string; reason?: string };

export type FieldDef = { key: string; label: string; secret: boolean; help?: string };

export interface Adapter {
  id: ProviderId;
  label: string;
  docs: string[];
  /** secret fields are stored in Vault (never shown again); the others are plain settings such as the account to pay from */
  fields: FieldDef[];
  /** cost in Cloudflare subrequests per payment (provider calls + one database call to record it), used to size batches */
  cost: number;
  /** true when the provider documents a webhook signature that we verify; false = the message is only a nudge and we ask the provider */
  signed: boolean;
  testHint: string;
  send(c: Creds, items: PayItem[], f: Fetcher): Promise<Outcome[]>;
  /** ask the provider where one payment stands (null = could not tell) */
  status(c: Creds, p: { id: number; ref: string; providerRef?: string | null }, f: Fetcher): Promise<Outcome | null>;
  test(c: Creds, f: Fetcher): Promise<{ ok: boolean; message: string }>;
  verify(raw: string, headers: (name: string) => string | null, c: Creds): Promise<boolean>;
  parse(raw: string): WebhookEvent[];
}
