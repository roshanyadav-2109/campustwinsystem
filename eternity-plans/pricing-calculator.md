# CampusTwin pricing calculator, leads and quotes (company console)

Owner request, 13 Dec 2026. Internal only: prices are never public. Covers **CampusTwin only**; the other Eternity products keep their own plans for now.

## Who uses it
Company console staff: owner, sales, customer success officers (CSMs). Institutions never see the rate card. They only see their own quote, and only in phase 2.

## 1. Rate card (versioned)
- **Owner edits it any time.** Every change is a new version with an effective date. Old quotes keep the version they were made with.
- **College / university:**
  - price per student per year = **% of the average yearly fee per student** (start 0.4%);
  - **minimum** (start ₹300) and **maximum** (start ₹1,500).
- **School:**
  - base **₹ per student per month** (start ₹30);
  - **tiers by yearly fee** (budget / standard / premium), each with its own rate or multiplier.
- **Volume discount bands** by student count.
- **Commitment discount** for 1, 2 or 3 years, plus an **optional yearly increase** (e.g. 5%) or a price lock.
- **Payment plan:**
  - yearly upfront (default), quarterly or monthly (with a surcharge);
  - **per batch for the whole course** (KIET model).
- **One-time set-up / data-migration fee:** by type and size.
- **GST 18%** shown separately. **SMS / WhatsApp credits** are never in the plan price.
- **Discount limits per role.** A CSM can give up to X%; more needs owner approval.

## 2. Leads
- **Where leads come from:**
  - the marketing site "Request a demo" form, which today emails office@ via formsubmit and will create a lead instead (with email kept as a copy);
  - **manual / outbound leads** added by staff for anyone we reach.
- **What a lead holds:** institution, type, city/state, campuses, student count, contact, products of interest, current ERP and what they pay (if known), owner (CSM), status, next follow-up, notes.
- **Statuses:** new, contacted, demo done, quote sent, won, lost (with a reason).
- **Duplicates:** flagged by email domain or institution name.
- **Form protection:** spam protection with Cloudflare Turnstile (free) plus a honeypot, and a DPDP consent tick on the form.

## 3. Automatic fee lookup
- An AI with web search finds the institution's published fees:
  - **colleges:** the 4-year programme fee divided by years;
  - **schools:** the yearly fee per class band.
- It returns the **average yearly fee, source links and the date**.
- **A CSM always confirms or edits it** before it is used. It never goes to the customer automatically.
- **Provider:** Gemini with Google Search grounding (key GEMINI_API_KEY, console Worker secret only). **Owner rule: this key is used ONLY for the fee lookup, nothing else.** Without a key, the CSM types the fee manually.

## 4. Calculator and quotes
- The calculator runs as soon as a lead has a student count and a fee:
  - **suggested price** per student per year, yearly total and multi-year totals;
  - set-up fee and GST;
  - **comparison with their current ERP spend** (the saving);
  - **internal margin** against our cost per student (staff only).
- **CSM can adjust:**
  - years, students per year (growth), campuses (one line per campus), payment plan;
  - discount within their limit, with a **reason**;
  - anything above the limit goes to **owner approval**.
- **Quotes:**
  - numbered (Q-2026-0001) with revisions (v1, v2…);
  - **valid until** a date;
  - statuses: draft, awaiting approval, sent, accepted, expired, lost.
- **Download price report (PDF)**, plain for now; the design comes later.
- **Audit log** of every price, discount and rate-card change.

## 5. Phase 2 (after this)
- Customer-facing "Your quote" page with online acceptance.
- GST invoice.
- Payment by Razorpay (test mode in the sandbox), bank transfer or purchase-order upload.
- "Get started" self sign-up with a trial, the first-login set-up guide, and a usage page.

## Owner additions (13 Dec 2026)
- **Cheque payments:** many institutions pay by cheque, not online. Record: cheque number, bank, cheque date, amount, received by, deposit date, status (received, deposited, cleared, bounced).
  - **Go-live rule (owner 13 Dec):** the account CAN go live before the money clears, including on a post-dated cheque or DD.
    - The onboarding team sets a **latest allowed cheque/DD date** per customer, e.g. 30 days after go-live.
    - A cheque or DD dated after that limit is refused at entry.
    - Live accounts with uncleared or future-dated cheques show in a "money pending" list with their dates.
    - A bounce, or no clearance by the limit, triggers the overdue steps: reminders, then restricted access (never data deletion).
  - **Bounced cheques:** reason, bounce charge, re-payment.
  - The receipt is issued on clearance, and reminders go out for post-dated cheques.
- **Other offline payments:** bank transfer (NEFT/RTGS) with proof upload, and DD (demand draft), handled the same way.
- **Console order after Sales:**
  1. Team and roles
  2. Quote acceptance and payment (online, cheque, DD, transfer, PO)
  3. Onboarding tracker
  4. Billing and renewals
  5. Customer health
  6. Activity log
  7. Owner dashboard

## Comparison before phase 2 (13 Dec 2026): quote acceptance, offline payments, GST invoices
- **Zoho Billing / Books (India):** the quote goes out as a public link or through the customer portal. The customer can accept or decline without logging in, or can first confirm their email or phone. Staff can also mark a quote accepted after an offline OK. An accepted quote can turn into a draft invoice or a sent invoice automatically. Payments are recorded against the invoice: cash, cheque or bank transfer, with a reference number, the bank and TDS deducted. Part payments are allowed and each one gets a receipt. GST invoices carry GSTIN, place of supply and HSN/SAC, use CGST+SGST within a state and IGST across states, and run in one consecutive series per financial year.
- **Chargebee:** a quote can be accepted three ways: "eSign and pay" (signs, then pays at once, so the account starts on payment), "eSign only" (payment later on net terms or a PO) and "pay only". Staff can mark a quote accepted after an email OK. A quote becomes a subscription, with automatic collection switched off for invoice or bank payment, and the PO number goes on the invoice.
- **Stripe Quotes:** the merchant finalises the quote and sends a PDF. Stripe has no customer accept button: the merchant marks it accepted (Dashboard or API), and that creates the invoice or subscription.
- **Indian B2B SaaS practice:** institutions pay by NEFT/RTGS (with a UTR), cheque or DD (often post-dated), and often only against a purchase order with 30–45 day terms. They deduct TDS (194J), so what arrives is less than the invoice. A **proforma invoice** goes out before payment when the buyer's process needs one, and the tax invoice follows. The account often goes live before the money clears, on trust plus a dated instrument.
- **What we take:**
  - a secure link, opened only after the contact proves their email (stronger than Zoho's link, since prices are private);
  - accept, ask for changes or decline on that page, with a typed name, designation, time, IP and device as the e-acceptance record;
  - staff can still record an offline acceptance;
  - the invoice is made on acceptance, and stays proforma until our GSTIN is set;
  - CGST+SGST or IGST by state, and one series per financial year;
  - payments recorded against the invoice, in part, with TDS;
  - cheque/DD go through received, deposited, then cleared or bounced, and the receipt is issued on clearance;
  - a transfer is confirmed by Billing;
  - a PO is accepted with payment terms;
  - the go-live rule is chosen per quote, as in Chargebee's three modes.
  - **Not copied:** automatic emailing (we have no sender yet) and e-signature providers.

## Student numbers grow during the contract (owner, 13 Dec 2026)
A quote is priced on an expected student count, for example 2,000. In later years, or in the middle of a year, the institution may have more students. The build must handle this:
- **Count:** active students are counted from CampusTwin itself (enrolled, not left or passed out), per campus, on a fixed count date each term or year. Billing and the customer see the same number.
- **True-up:** students above the contracted count are billed at the contract's own per-student rate (the same discounts and locked price), pro-rated for the months left. This is an extra invoice. The contract never re-prices from scratch.
- **Next year's invoice:** each year-2/year-3 invoice uses the actual count on the count date (or the contracted minimum, whichever is higher), not the original estimate.
- **Allowance:** an optional allowance per contract, for example +5% over the count at no charge. Owner/Billing sets it on the quote.
- **Fewer students:** no refund during the term. The contracted count is the minimum, unless the contract says otherwise.
- **Volume bands:** if the higher count crosses a band, the lower band rate applies from the next invoice. This rewards growth.
- **Visibility:** the main admin's usage page shows contracted students, current active students, the allowance and the expected true-up. Billing gets a "students over contract" list, and the customer gets a heads-up before any true-up invoice.
- **Calculator:** a "growth per year %" field already exists. Quotes should show year-by-year expected students and say that extra students are billed at the same rate.

## Comparison before the console's onboarding, renewals, health and owner dashboard (16 Dec 2026)
From earlier knowledge; not re-checked on the web this session.
- **Chargebee:** a subscription carries its term, billing period and renewal date. Invoices are raised on the schedule, with renewal reminders sent N days before the term ends. Usage-based charges are reported as "metered" usage and billed at the period end, or as a mid-term change: an add-on quantity raised mid-term is charged pro-rated for the days left. Dunning (retries, then the account is paused or cancelled) follows failed payments.
- **Zoho Billing:** much the same. Renewal and payment reminders are set per plan, metered billing comes from recorded usage, and a quantity change mid-term is pro-rated. An "Unbilled charges" list collects what is still to invoice.
- **Gainsight / ChurnZero:** a health score per customer is built from weighted measures: product usage (logins, key features), support tickets, payment status, onboarding stage, NPS and the CSM's own view. A score falling below a line goes to an "at risk" list with the reasons, which the CSM works through.
- **What we take:**
  - the contract schedule (year 2/3, quarterly and monthly invoices) and renewal dates with reminders at 90/60/30 days, shown in the console. Nothing is emailed: there is no sender yet;
  - the true-up as a pro-rated mid-term charge at the contract's own rate. The customer is told before the invoice, and the count comes from CampusTwin itself, not from a usage feed;
  - a simple, explained score: staff active, attendance marked, families signing in, marks entered, payment status and open tickets. Each part shows its points, and the at-risk list says why. No NPS or survey yet;
  - **not copied:** automatic dunning retries (most of our payments are offline) and custom score builders.
