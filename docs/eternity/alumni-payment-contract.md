# Eternity Alumni: payment contract (frozen by package D)

Alumni never holds money. Payments use the institution's own gateway keys (Vault, per organisation). The amount always comes from the database. One credit per provider payment id.

## For package C (paid tickets)

Worker side, `apps/alumni/src/lib/payments/index.ts`:

```ts
startPayment({ db?, guest?, orgId, purpose: "donation"|"ticket"|"membership", refId, amount, payer: { name, email?, phone?, meta? }, returnPath })
  -> { ok: true, publicId, redirectUrl } | { ok: false, error }
gatewayStatus(orgId) -> { on, provider?, mode? }      // is online payment switched on
paymentStatus(publicId) -> { status, purpose, ref_id, amount, paid_at, needs_review } | null
```

- Ticket: `purpose: "ticket"`, `refId` = the registration id, `amount` is ignored (taken from the registration by the amount hook below). Signed-in member: pass `db` (their client). Public event page guest: pass `guest: true` (payer needs name and email).
- Redirect the payer to `redirectUrl`. They come back to `returnPath` with `?pay=paid|pending|failed&ref=<publicId>`. Treat the registration as confirmed only when the database hook says so (below), never from the query string.
- Before offering a paid ticket, call `gatewayStatus(orgId)`; if `on` is false keep tickets free-only.

Database side, `alum.payment` (columns frozen): `id bigint, org_id uuid, public_id text unique (24 hex), purpose text, ref_id bigint, amount numeric(15,2), currency text, provider text, mode text, is_test boolean, provider_order_id text, provider_payment_id text (unique per org+provider), status text (created|paid|failed|refunded|expired), failure_reason text, payer jsonb, member_id bigint, created_by uuid, raw jsonb (capped), needs_review boolean, review_reason text, refunded_amount numeric, result_ref bigint, paid_at, expires_at, created_at`.

Functions:

- `alum.create_payment(p_org uuid, p_purpose text, p_ref_id bigint, p_amount numeric, p_payer jsonb default '{}') returns table(public_id text, amount numeric, provider text, mode text, currency text)` (authenticated, member or staff of the org). `alum.create_payment_guest(same)` is service role only.
- `alum.payment_status(p_public_id text)`, `alum.gateway_status(p_org uuid)`.

Hooks: C registers its three functions once, in its own migration, with
`insert into alum.payment_hook (purpose, amount_fn, paid_fn, refund_fn) values ('ticket', 'alum.ticket_payment_amount', 'alum.ticket_payment_paid', 'alum.ticket_payment_refunded') on conflict (purpose) do update ...`
(C migrations must run after 0368). The three functions, all `security definer set search_path = ''`, revoked from public/anon/authenticated, granted to service_role and postgres:

- `alum.ticket_payment_amount(p_org uuid, p_ref_id bigint) returns numeric` — the total due for that pending registration (raise an exception with a plain sentence if it is not payable, e.g. already paid, cancelled, sold out).
- `alum.ticket_payment_paid(p_payment_id bigint) returns void` — confirm the registration (idempotent). Called inside the payment transaction, so a failure here marks the payment `needs_review` but the money is still recorded.
- `alum.ticket_payment_refunded(p_payment_id bigint, p_amount numeric, p_reason text) returns void` — cancel the registration (never delete).

Hook function names must match `^alum\.[a-z_0-9]+$`.

## Routes owned by D (public paths A must allow in proxy.ts)

`/give/*` (public campaign page, `/give/pay/<gateway>/<id>` checkout steps, `/give/receipt/<payment ref>`) and `/api/pay/*` (return, test gateway, webhook `/api/pay/webhook/<gateway>/<webhook_public_id>`). proxy.ts already lists `/give` and `/api/pay`.

## Added later (same contract)

- Gateways: razorpay, payu, cashfree, paypal (INR; the account must accept INR) and the test gateway; keys per institution (non-secret id in settings, secrets in Vault). `GATEWAY_CHOICES` is in `lib/payments/choices.ts`.
- Purpose `membership` is handled by package D (hooks registered in 0375): `startPayment({ db, orgId, purpose: "membership", refId: <id from alum.start_membership>, amount: 0, ... })`. Dues receipts use series MEM and are never 80G.
- `alum.receipt_by_payment(public_id)` gives the payer their receipt (service role); page `/give/receipt/<ref>`.
- Package C: tickets go through `startPayment`; the payer returns to `returnPath` with `?pay=paid|pending|failed&ref=<publicId>`. Register the three hook functions with `insert into alum.payment_hook` (0368 is live).
