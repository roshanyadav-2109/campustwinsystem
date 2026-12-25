// Past gateway payments: one shape for every gateway, the parsers of each gateway's answers, and the reader of their downloaded
// CSV reports. No imports and no network here, so the browser (CSV), the server (API) and the tests all use it.
// Every detail a gateway returns is kept: `detail` holds it grouped for the screen and `raw` holds the record as it came,
// after scrub() has masked anything that could be a full card or bank account number and dropped keys and signatures.

export type Dict = Record<string, unknown>;
export type GwDetail = {
  payment: Dict; method: Dict; payer: Dict; fees: Dict; settlement: Dict;
  refunds: Dict; disputes: Dict; notes: Dict;
};
export type GwRecord = {
  id: string;
  order_id: string | null;
  amount: number | null;       // rupees; null: extra detail for a payment fetched elsewhere (merged by id)
  currency: string | null;
  status: string | null;
  paid_at: string | null;      // ISO, with offset
  method: string | null;
  payer: { name: string | null; email: string | null; phone: string | null };
  fee: number | null;          // gateway fee including tax, rupees
  detail: GwDetail;
  raw: Dict;                   // by source: payment, settlement, refund_<id> ...
};

// ------------------------------------------------------------ small helpers
export const isObj = (v: unknown): v is Dict => !!v && typeof v === "object" && !Array.isArray(v);
const obj = (v: unknown): Dict => (isObj(v) ? v : {});
const arr = (v: unknown): Dict[] => (Array.isArray(v) ? v.filter(isObj) : []);
const str = (v: unknown): string | null => {
  if (v === null || v === undefined || typeof v === "object") return null;
  const s = String(v).trim();
  return s === "" || s.toUpperCase() === "NA" || s === "null" ? null : s;
};
export const num = (v: unknown): number | null => {
  const s = str(v);
  if (s === null) return null;
  const n = Number(s.replace(/[,₹\s]/g, "").replace(/^(INR|Rs\.?)/i, ""));
  return Number.isFinite(n) ? n : null;
};
const round = (n: number) => Math.round(n * 100) / 100;
const sum = (...v: (number | null)[]) => (v.every((x) => x === null) ? null : round(v.reduce<number>((s, x) => s + (x ?? 0), 0)));
const paise = (v: unknown) => { const n = num(v); return n === null ? null : round(n / 100); };
// only the keys that have a value
function pick(pairs: Dict): Dict {
  return Object.fromEntries(Object.entries(pairs).filter(([, v]) => v !== null && v !== undefined && v !== ""));
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
// Unix seconds, ISO text or the gateways' "YYYY-MM-DD HH:mm:ss" / "DD-MM-YYYY HH:mm" (India time when no zone is given).
export function toIso(v: unknown): string | null {
  if (typeof v === "number" || (typeof v === "string" && /^\d{10}$/.test(v.trim()))) {
    const n = Number(v);
    return n > 0 ? new Date(n * 1000).toISOString() : null;
  }
  const s = str(v);
  if (!s) return null;
  let y: number, m: number, d: number, rest: string;
  let x = /^(\d{4})-(\d{1,2})-(\d{1,2})(.*)$/.exec(s);
  if (x) { y = +x[1]; m = +x[2]; d = +x[3]; rest = x[4]; }
  else if ((x = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})(.*)$/.exec(s))) { d = +x[1]; m = +x[2]; y = +x[3]; rest = x[4]; }
  else if ((x = /^(\d{1,2})[-\s]([A-Za-z]{3})[a-z]*[-\s,]+(\d{4})(.*)$/.exec(s))) { d = +x[1]; m = MONTHS.indexOf(x[2].toLowerCase()) + 1; y = +x[3]; rest = x[4]; }
  else return null;
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const t = /(\d{1,2}):(\d{2})(?::(\d{2}))?(\.\d+)?\s*(AM|PM)?\s*(Z|[+-]\d{2}:?\d{2})?/i.exec(rest);
  let h = 0, mi = 0, se = 0, zone = "+05:30";
  if (t) {
    h = +t[1]; mi = +t[2]; se = +(t[3] ?? 0);
    if (t[5]) h = (h % 12) + (t[5].toUpperCase() === "PM" ? 12 : 0);
    if (t[6]) zone = t[6].toUpperCase() === "Z" ? "Z" : t[6].replace(/^([+-]\d{2})(\d{2})$/, "$1:$2");
  }
  const p = (n: number) => String(n).padStart(2, "0");
  const at = new Date(`${y}-${p(m)}-${p(d)}T${p(h)}:${p(mi)}:${p(se)}${zone}`);
  return Number.isNaN(at.getTime()) ? null : at.toISOString();
}
export const istDay = (iso: string) => new Date(Date.parse(iso) + 5.5 * 3600e3).toISOString().slice(0, 10);

// ------------------------------------------------------------ never keep secrets or full numbers
const DROP = /(secret|salt|password|passwd|^hash$|_hash$|signature|^token$|access_code|working_key|api_?key|^key$|cvv|^otp|^pin$)/i;
const CARD = /(card.?(no|num|number)$|cardnum|^card_?number$|^pan$)/i;
const ACCOUNT = /(account.?(no|num|number)$)/i;
const last4 = (s: string) => `XXXX${s.replace(/\D/g, "").slice(-4)}`;
function luhn(d: string) {
  let s = 0;
  for (let i = 0; i < d.length; i++) {
    let n = +d[d.length - 1 - i];
    if (i % 2) { n *= 2; if (n > 9) n -= 9; }
    s += n;
  }
  return s % 10 === 0;
}
export function scrub(v: unknown, key = "", depth = 0): unknown {
  if (depth > 6) return null;
  if (Array.isArray(v)) return v.slice(0, 50).map((x) => scrub(x, key, depth + 1));
  if (isObj(v)) {
    return Object.fromEntries(Object.entries(v).slice(0, 120).filter(([k]) => !DROP.test(k)).map(([k, x]) => [k.slice(0, 80), scrub(x, k, depth + 1)]));
  }
  if (typeof v !== "string" && typeof v !== "number") return v;
  const s = String(v);
  const digits = s.replace(/[\s-]/g, "");
  if (CARD.test(key)) return /[X*x]{2,}/.test(s) ? s : digits.length > 4 ? last4(digits) : s;
  if (ACCOUNT.test(key)) return /^\d{7,}$/.test(digits) ? last4(digits) : s;
  if (/card|account|^udf|param|note/i.test(key) && /^\d{13,19}$/.test(digits) && luhn(digits)) return last4(digits);
  return typeof v === "string" && v.length > 600 ? v.slice(0, 600) : v;
}

type Parts = Partial<Omit<GwRecord, "detail" | "raw" | "payer">> & { id: string; payer?: Partial<GwRecord["payer"]>; detail?: Partial<GwDetail>; source: string; raw: unknown };
export function record(p: Parts): GwRecord {
  const d = p.detail ?? {};
  return {
    id: p.id.slice(0, 120), order_id: p.order_id?.slice(0, 120) ?? null, amount: p.amount ?? null, currency: p.currency ?? null,
    status: p.status ?? null, paid_at: p.paid_at ?? null, method: p.method?.slice(0, 40) ?? null, fee: p.fee ?? null,
    payer: { name: p.payer?.name?.slice(0, 120) ?? null, email: p.payer?.email?.slice(0, 200).toLowerCase() ?? null, phone: p.payer?.phone?.slice(0, 20) ?? null },
    detail: {
      payment: obj(scrub(d.payment ?? {})), method: obj(scrub(d.method ?? {})), payer: obj(scrub(d.payer ?? {})), fees: obj(scrub(d.fees ?? {})),
      settlement: obj(scrub(d.settlement ?? {})), refunds: obj(scrub(d.refunds ?? {})), disputes: obj(scrub(d.disputes ?? {})), notes: obj(scrub(d.notes ?? {}, "note")),
    },
    raw: { [p.source]: scrub(p.raw) },
  };
}

// every udf / merchant parameter that carries a value
function fields(r: Dict, test: RegExp): Dict {
  return Object.fromEntries(Object.entries(r).filter(([k, v]) => test.test(k) && str(v) !== null));
}

// ------------------------------------------------------------ Razorpay (amounts in paise)
export function parseRazorpayPayments(body: unknown): GwRecord[] {
  return arr(obj(body).items).filter((r) => str(r.id)).map((r) => {
    const card = obj(r.card), upi = obj(r.upi), acq = obj(r.acquirer_data), emi = obj(r.emi);
    const notes = obj(r.notes);
    const fee = paise(r.fee), tax = paise(r.tax);
    const name = str(notes.name) ?? str(notes.student) ?? str(card.name);
    return record({
      id: str(r.id)!, order_id: str(r.order_id), amount: paise(r.amount), currency: str(r.currency), status: str(r.status),
      paid_at: toIso(r.created_at), method: str(r.method), fee,
      payer: { name, email: str(r.email), phone: str(r.contact) },
      detail: {
        payment: pick({ "Payment id": str(r.id), "Order id": str(r.order_id), "Invoice id": str(r.invoice_id), "Status": str(r.status), "Amount": paise(r.amount), "Currency": str(r.currency),
          "Created": toIso(r.created_at), "Captured": r.captured === true ? "Yes" : r.captured === false ? "No" : null, "Description": str(r.description), "International": r.international === true ? "Yes" : null,
          "Error": str(r.error_description) }),
        method: pick({ "Method": str(r.method), "Card network": str(card.network), "Card issuer": str(card.issuer), "Card last 4": str(card.last4), "Card type": str(card.type), "Card sub type": str(card.sub_type),
          "Name on card": str(card.name), "UPI id": str(r.vpa) ?? str(upi.vpa), "UPI account type": str(upi.payer_account_type), "Bank": str(r.bank), "Wallet": str(r.wallet),
          "EMI months": str(emi.duration), "EMI interest rate": str(emi.rate), "EMI issuer": str(emi.issuer), "Bank transaction id": str(acq.bank_transaction_id), "RRN": str(acq.rrn),
          "UPI transaction id": str(acq.upi_transaction_id), "Auth code": str(acq.auth_code) }),
        payer: pick({ "Name": name, "Email": str(r.email), "Phone": str(r.contact), "Customer id": str(r.customer_id) }),
        fees: pick({ "Gateway fee (with GST)": fee, "GST on fee": tax }),
        refunds: num(r.amount_refunded) ? { summary: pick({ "Amount refunded": paise(r.amount_refunded), "Refund status": str(r.refund_status) }) } : {},
        notes,
      },
      source: "payment", raw: r,
    });
  });
}
export function parseRazorpayRecon(body: unknown): GwRecord[] {
  return arr(obj(body).items).filter((r) => r.type === "payment" && str(r.entity_id)).map((r) => record({
    id: str(r.entity_id)!,
    detail: {
      settlement: pick({ "Settled": r.settled === true ? "Yes" : r.settled === false ? "No" : null, "Settlement id": str(r.settlement_id), "UTR": str(r.settlement_utr), "Settled on": toIso(r.settled_at),
        "Net settled amount": paise(r.credit) }),
      fees: pick({ "Gateway fee (with GST)": paise(r.fee), "GST on fee": paise(r.tax) }),
      method: pick({ "Card network": str(r.card_network), "Card issuer": str(r.card_issuer), "Card type": str(r.card_type) }),
      disputes: str(r.dispute_id) ? { [str(r.dispute_id)!]: { "Dispute id": str(r.dispute_id) } } : {},
      payment: pick({ "Receipt number on the order": str(r.order_receipt) }),
    },
    source: "settlement", raw: r,
  }));
}
export function parseRazorpayRefunds(body: unknown): GwRecord[] {
  return arr(obj(body).items).filter((r) => str(r.payment_id) && str(r.id)).map((r) => record({
    id: str(r.payment_id)!,
    detail: { refunds: { [str(r.id)!]: pick({ "Refund id": str(r.id), "Amount": paise(r.amount), "Status": str(r.status), "Date": toIso(r.created_at), "Speed": str(r.speed_processed), "ARN": str(obj(r.acquirer_data).arn) }) } },
    source: `refund_${str(r.id)}`, raw: r,
  }));
}
export function parseRazorpayDisputes(body: unknown): GwRecord[] {
  return arr(obj(body).items).filter((r) => str(r.payment_id) && str(r.id)).map((r) => record({
    id: str(r.payment_id)!,
    detail: { disputes: { [str(r.id)!]: pick({ "Dispute id": str(r.id), "Amount": paise(r.amount), "Status": str(r.status), "Phase": str(r.phase), "Reason": str(r.reason_code), "Raised on": toIso(r.created_at), "Respond by": toIso(r.respond_by) }) } },
    source: `dispute_${str(r.id)}`, raw: r,
  }));
}

// ------------------------------------------------------------ Cashfree (POST /pg/recon, and the payments of an order)
export function parseCashfreeRecon(body: unknown): GwRecord[] {
  return arr(obj(body).data).flatMap((e) => {
    const ev = obj(e.event_details), o = obj(e.order_details), c = obj(e.customer_details), p = obj(e.payment_details), s = obj(e.settlement_details),
      rf = obj(e.refund_details), dp = obj(e.dispute_details);
    const id = str(p.cf_payment_id);
    if (!id) return [];
    const type = String(ev.event_type ?? "").toUpperCase();
    if (type === "PAYMENT") {
      const fee = sum(num(p.payment_service_charge) ?? num(ev.event_service_charge), num(p.payment_service_tax) ?? num(ev.event_service_tax));
      return [record({
        id, order_id: str(o.order_id), amount: num(p.payment_amount) ?? num(ev.event_amount), currency: str(p.payment_currency) ?? str(o.order_currency),
        status: str(p.status) ?? str(ev.event_status), paid_at: toIso(p.payment_time) ?? toIso(ev.event_time), method: str(p.payment_group), fee,
        payer: { name: str(c.customer_name), email: str(c.customer_email), phone: str(c.customer_phone) },
        detail: {
          payment: pick({ "Payment id": id, "Order id": str(o.order_id), "Order amount": num(o.order_amount), "Status": str(p.status), "Amount": num(p.payment_amount), "Currency": str(p.payment_currency), "Paid at": toIso(p.payment_time) }),
          method: pick({ "Method": str(p.payment_group), "Bank reference": str(p.bank_reference) }),
          payer: pick({ "Name": str(c.customer_name), "Email": str(c.customer_email), "Phone": str(c.customer_phone), "Customer id": str(c.customer_id), "Bank code": str(c.customer_bank_code), "Bank IFSC": str(c.customer_bank_ifsc) }),
          fees: pick({ "Gateway fee": num(p.payment_service_charge), "GST on fee": num(p.payment_service_tax) }),
          settlement: pick({ "Settlement id": str(s.cf_settlement_id), "UTR": str(s.utr), "Settled on": toIso(s.settlement_date), "Initiated on": toIso(s.settlement_initiated_on),
            "Net settled amount": num(s.amount_settled) ?? num(ev.event_settlement_amount), "Settlement charge": num(s.settlement_charge), "Settlement type": str(s.settlement_type), "Remarks": str(s.remarks) }),
          notes: obj(o.order_tags),
        },
        source: "settlement", raw: e,
      })];
    }
    const key = str(rf.refund_id) ?? str(ev.event_id) ?? type;
    if (type.startsWith("REFUND")) return [record({ id, detail: { refunds: { [key]: pick({ "Refund id": str(rf.refund_id), "Type": type, "Amount": num(ev.event_amount), "Status": str(ev.event_status), "Date": toIso(rf.refund_processed_at) ?? toIso(ev.event_time), "ARN": str(rf.refund_arn), "Note": str(rf.refund_note) }) } }, source: `refund_${key}`, raw: e })];
    if (type.startsWith("DISPUTE") || type.startsWith("CHARGEBACK")) return [record({ id, detail: { disputes: { [key]: pick({ "Type": type, "Amount": num(ev.event_amount), "Status": str(ev.event_status), "Category": str(dp.dispute_category), "Resolved on": toIso(dp.dispute_resolved_on) ?? toIso(dp.resolved_on), "Closed in favour of": str(dp.closed_in_favor_of), "Note": str(dp.dispute_note), "Date": toIso(ev.event_time) }) } }, source: `dispute_${key}`, raw: e })];
    return [];
  });
}
export function parseCashfreePayments(body: unknown): GwRecord[] {
  return arr(body).filter((r) => String(r.payment_status).toUpperCase() === "SUCCESS" && str(r.cf_payment_id)).map((r) => {
    const m = obj(r.payment_method);
    const kind = Object.keys(m).find((k) => isObj(m[k])) ?? "";
    const x = obj(m[kind]), emi = obj(x.emi_details), g = obj(r.payment_gateway_details);
    return record({
      id: str(r.cf_payment_id)!,
      detail: {
        payment: pick({ "Captured": r.is_captured === true ? "Yes" : r.is_captured === false ? "No" : null, "Completed": toIso(r.payment_completion_time), "Message": str(r.payment_message), "Bank reference": str(r.bank_reference), "Auth id": str(r.auth_id), "Gateway order id": str(g.gateway_order_id), "Gateway payment id": str(g.gateway_payment_id) }),
        method: pick({ "Method": kind || str(r.payment_group), "Channel": str(x.channel), "Card network": str(x.card_network), "Card issuer": str(x.card_bank_name), "Card last 4": str(x.card_number)?.replace(/\D/g, "").slice(-4) ?? null, "Card type": str(x.card_type), "Card sub type": str(x.card_sub_type), "Card country": str(x.card_country),
          "UPI id": str(x.upi_id), "UPI IFSC": str(x.upi_payer_ifsc), "Bank": str(x.netbanking_bank_name) ?? str(x.banktransfer_bank_name), "Bank code": str(x.netbanking_bank_code), "App or wallet": str(x.provider), "EMI months": str(x.emi_tenure) ?? str(emi.emi_tenure), "EMI amount": num(emi.emi_amount), "EMI interest": num(emi.emi_interest) }),
      },
      source: "payment", raw: r,
    });
  });
}

// ------------------------------------------------------------ PayU (get_Transaction_Details)
export function parsePayu(body: unknown): GwRecord[] {
  return arr(obj(body).Transaction_details).filter((r) => str(r.id) && /^(success|captured|settled)/i.test(String(r.status ?? ""))).map((r) => {
    const fee = sum(num(r.mer_service_fee), num(r.mer_service_tax));
    const name = [str(r.firstname), str(r.lastname)].filter(Boolean).join(" ") || null;
    return record({
      id: str(r.id)!, order_id: str(r.txnid), amount: num(r.amount) ?? num(r.amt), currency: "INR", status: str(r.status), paid_at: toIso(r.addedon), method: str(r.mode), fee,
      payer: { name, email: str(r.email), phone: str(r.phone) },
      detail: {
        payment: pick({ "PayU id": str(r.id), "Transaction id": str(r.txnid), "Status": str(r.status), "Amount": num(r.amount), "Discount": num(r.discount) || null, "Additional charges": num(r.additional_charges) || null, "Product": str(r.productinfo), "Created": toIso(r.addedon), "Offer": str(r.offer_key), "Error": str(r.failure_reason) }),
        method: pick({ "Method": str(r.mode), "Card last 4": str(r.card_no)?.replace(/\D/g, "").slice(-4) ?? null, "Card type": str(r.cardtype), "Bank": str(r.bank_name), "Bank code": str(r.ibibo_code), "Payment gateway": str(r.payment_gateway), "Bank reference": str(r.bank_ref_no) ?? str(r.bank_ref_num), "Bank detail": str(r.field2) }),
        payer: pick({ "Name": name, "Email": str(r.email), "Phone": str(r.phone), "IP address": str(r.ip) }),
        fees: pick({ "Gateway fee": num(r.mer_service_fee), "GST on fee": num(r.mer_service_tax) }),
        settlement: pick({ "Settlement id": str(r.settlement_id), "UTR": str(r.UTR_no), "Settled on": toIso(r.value_date), "Net settled amount": num(r.amount_settled) }),
        notes: fields(r, /^udf\d+$/i),
      },
      source: "payment", raw: r,
    });
  });
}

// ------------------------------------------------------------ Easebuzz (POST /transaction/v2/retrieve/date)
export function parseEasebuzz(body: unknown): GwRecord[] {
  return arr(obj(body).data).filter((r) => str(r.easepayid) && String(r.status ?? "").toLowerCase() === "success").map((r) => {
    const charge = num(r.service_charge) ?? num(r.transaction_charges), tax = num(r.service_tax);
    return record({
      id: str(r.easepayid)!, order_id: str(r.txnid), amount: num(r.amount) ?? num(r.net_debit_amount) ?? num(r.total_debit_amount), currency: "INR", status: str(r.status),
      paid_at: toIso(r.addedon) ?? toIso(r.transaction_date), method: str(r.mode) ?? str(r.card_type) ?? str(r.payment_source), fee: sum(charge, tax),
      payer: { name: str(r.firstname), email: str(r.email), phone: str(r.phone) },
      detail: {
        payment: pick({ "Easebuzz id": str(r.easepayid), "Transaction id": str(r.txnid), "Status": str(r.status), "Amount": num(r.amount), "Amount debited": num(r.net_debit_amount), "Total debited": num(r.total_debit_amount), "Product": str(r.productinfo), "Created": toIso(r.addedon), "Error": str(r.error_Message) ?? str(r.error) }),
        method: pick({ "Method": str(r.mode), "Card type": str(r.card_type), "Card category": str(r.cardCategory), "Card last 4": str(r.cardnum)?.replace(/\D/g, "").slice(-4) ?? null, "UPI id": str(r.upi_va), "Bank": str(r.bank_name), "Bank code": str(r.bankcode), "Bank reference": str(r.bank_ref_num), "Payment source": str(r.payment_source) }),
        payer: pick({ "Name": str(r.firstname), "Email": str(r.email), "Phone": str(r.phone) }),
        fees: pick({ "Gateway fee": charge, "GST on fee": tax, "Deduction percentage": num(r.deduction_percentage) }),
        settlement: pick({ "Net settled amount": num(r.settlement_amount), "UTR": str(obj(r.payout_details).bank_transaction_id), "Settled on": toIso(obj(r.payout_details).payout_date), "Settlement id": str(obj(r.payout_details).payout_id) }),
        notes: fields(r, /^udf\d+$/i),
      },
      source: "payment", raw: r,
    });
  });
}

// ------------------------------------------------------------ CCAvenue (orderLookup, after decryption)
export function parseCcavenue(body: unknown): { records: GwRecord[]; pages: number; error: string | null } {
  const root = obj(obj(body).Order_Lookup_Result ?? body);
  const list = root.order_Status_List;
  const rows = Array.isArray(list) ? arr(list) : arr(obj(list).order).concat(isObj(obj(list).order) ? [obj(obj(list).order)] : []);
  const records = rows.filter((r) => str(r.reference_no) && /^(shipped|successful|success)$/i.test(String(r.order_status ?? ""))).map((r) => {
    const flat = num(r.order_fee_flat), perc = num(r.order_fee_perc_value), tax = num(r.order_tax);
    return record({
      id: str(r.reference_no)!, order_id: str(r.order_no), amount: num(r.order_amt), currency: str(r.order_currncy) ?? str(r.order_currency) ?? str(r.order_curr) ?? "INR",
      status: str(r.order_status), paid_at: toIso(r.order_date_time), method: str(r.order_option_type)?.replace(/^OPT/, "") ?? null, fee: sum(flat, perc, tax),
      payer: { name: str(r.order_bill_name), email: str(r.order_bill_email), phone: str(r.order_bill_tel) },
      detail: {
        payment: pick({ "CCAvenue reference": str(r.reference_no), "Order number": str(r.order_no), "Status": str(r.order_status), "Status changed": toIso(r.order_status_date_time), "Created": toIso(r.order_date_time), "Amount": num(r.order_amt), "Captured amount": num(r.order_capt_amt) || null, "Gross amount": num(r.order_gross_amt), "Discount": num(r.order_discount) || null, "Risk": str(r.order_fraud_status), "Bank answer": str(r.order_bank_response) }),
        method: pick({ "Method": str(r.order_option_type), "Card": str(r.order_card_name), "Bank": str(r.order_gtw_id), "Bank reference": str(r.order_bank_ref_no), "Device": str(r.order_device_type) }),
        payer: pick({ "Name": str(r.order_bill_name), "Email": str(r.order_bill_email), "Phone": str(r.order_bill_tel), "Address": str(r.order_bill_address), "City": str(r.order_bill_city), "State": str(r.order_bill_state), "PIN": str(r.order_bill_zip), "Country": str(r.order_bill_country), "IP address": str(r.order_ip) }),
        fees: pick({ "Gateway fee": sum(flat, perc), "GST on fee": tax, "TDS": num(r.order_TDS) || null }),
        notes: { ...fields(r, /^(param_value|merchant_param)\d$/i), ...pick({ "Order notes": str(r.order_notes) }) },
      },
      source: "payment", raw: r,
    });
  });
  const failed = String(root.status ?? "0") === "1" || !!str(root.error_code);
  return { records, pages: num(root.page_count) ?? 1, error: failed ? str(root.error_desc) ?? "CCAvenue refused the request" : null };
}

// ------------------------------------------------------------ the built-in test gateway: a few made-up past payments
export type Sample = { admission_no?: string | null; name?: string | null; email?: string | null; phone?: string | null };
export function testPayments(from: string, to: string, samples: Sample[]): GwRecord[] {
  const span = Math.max(0, Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 864e5));
  const day = (i: number) => new Date(Date.parse(`${from}T00:00:00Z`) + Math.round((span * i) / 5) * 864e5).toISOString().slice(0, 10);
  const methods = ["upi", "card", "netbanking", "upi", "wallet"];
  const amounts = [1500, 2750, 500, 1200, 999];
  return amounts.map((amount, i) => {
    const s = i < 3 ? samples[i] : undefined;          // the last two match nobody
    const d = day(i), id = `pay_test_${d.replace(/-/g, "")}_${i + 1}`, method = methods[i];
    const fee = round(amount * 0.02 * 1.18), tax = round(amount * 0.02 * 0.18);
    const name = s?.name ?? `Walk-in payer ${i + 1}`;
    const notes: Dict = s?.admission_no ? { admission_no: s.admission_no, purpose: "Fees" } : { purpose: "Fees" };
    const at = toIso(`${d} 11:${10 + i}:00`)!;
    const m: Dict = method === "card" ? { "Method": "card", "Card network": "Visa", "Card issuer": "HDFC", "Card last 4": "1111", "Card type": "debit" }
      : method === "upi" ? { "Method": "upi", "UPI id": "payer@upi" } : method === "netbanking" ? { "Method": "netbanking", "Bank": "SBIN" } : { "Method": "wallet", "Wallet": "payzapp" };
    return record({
      id, order_id: `order_test_${d.replace(/-/g, "")}_${i + 1}`, amount, currency: "INR", status: "captured", paid_at: at, method, fee,
      payer: { name, email: s?.email ?? null, phone: s?.phone ?? null },
      detail: {
        payment: { "Payment id": id, "Status": "captured", "Amount": amount, "Currency": "INR", "Created": at },
        method: m,
        payer: pick({ "Name": name, "Email": s?.email ?? null, "Phone": s?.phone ?? null }),
        fees: { "Gateway fee (with GST)": fee, "GST on fee": tax },
        settlement: { "Settlement id": `setl_test_${d.replace(/-/g, "")}`, "UTR": `TEST${d.replace(/-/g, "")}01`, "Settled on": toIso(d), "Net settled amount": round(amount - fee) },
        notes,
      },
      source: "payment", raw: { id, amount, method, notes, test: true },
    });
  });
}

// ------------------------------------------------------------ downloaded CSV reports
const norm = (h: string) => h.toLowerCase().replace(/[^a-z0-9]/g, "");
// column names, in order of preference, as the gateways' transaction and settlement reports head them
const COLS: Record<string, string[]> = {
  id: ["cfpaymentid", "cashfreepaymentid", "paymentid", "razorpaypaymentid", "easepayid", "easebuzzid", "payuid", "mihpayid", "ccavenuereference", "ccavenuereferenceno", "ccavenueref", "referenceno", "txnid", "gatewaypaymentid", "referenceid", "id", "transactionid", "entityid"],
  order: ["orderid", "orderno", "ordernumber", "merchanttransactionid", "merchanttxnid", "transactionid", "txnid"],
  amount: ["amount", "paymentamount", "transactionamount", "orderamount", "orderamt", "grossamount", "txnamount", "amountinr"],
  status: ["status", "paymentstatus", "transactionstatus", "txnstatus", "orderstatus"],
  date: ["createdat", "paymenttime", "paymentdate", "transactiontime", "transactiondate", "txndate", "orderdatetime", "orderdate", "addedon", "orderdatecreated", "datecreated", "date"],
  method: ["method", "paymentmode", "paymentmethod", "paymentgroup", "mode", "paymentoptiontype", "cardtype"],
  name: ["customername", "firstname", "billingname", "billname", "payername", "studentname", "name"],
  email: ["email", "customeremail", "billingemail", "billemail", "payeremail"],
  phone: ["contact", "phone", "customerphone", "mobile", "billingtel", "billtel", "phonenumber", "mobileno"],
  fee: ["fee", "gatewayfee", "servicecharge", "paymentservicecharge", "merservicefee", "mdr", "transactioncharges", "charges"],
  tax: ["tax", "servicetax", "paymentservicetax", "merservicetax", "gst", "gstoncharges"],
  utr: ["utr", "settlementutr", "utrno"],
  settlement: ["settlementid", "cfsettlementid"],
  settled: ["settledat", "settlementdate", "settledon", "valuedate"],
  net: ["netamount", "settlementamount", "amountsettled", "netsettlementamount"],
  refunded: ["amountrefunded", "refundamount", "refundedamount"],
};
const OK_STATUS = /^(captured|success|successful|succeeded|shipped|paid|charged|settled|completed|transactionsuccessful)$/;

export function parseReport(rows: string[][]): { records: GwRecord[]; skipped: number; error: string | null } {
  if (rows.length < 2) return { records: [], skipped: 0, error: "The file has no rows." };
  const head = rows[0].map(norm);
  const at: Record<string, number> = {};
  const used = new Set<number>();
  for (const [k, names] of Object.entries(COLS)) {
    for (const n of names) {
      const i = head.indexOf(n);
      // the order id may not be the same column as the payment id
      if (i >= 0 && !(k === "order" && used.has(i))) { at[k] = i; used.add(i); break; }
    }
  }
  const missing = [["id", "payment id"], ["amount", "amount"], ["date", "date"]].filter(([k]) => at[k] === undefined).map(([, t]) => t);
  if (missing.length) return { records: [], skipped: 0, error: `No ${missing.join(", ")} column found. Upload the gateway's transactions report as it was downloaded.` };
  const records: GwRecord[] = [];
  let skipped = 0;
  for (const r of rows.slice(1)) {
    const get = (k: string) => (at[k] === undefined ? null : str(r[at[k]]?.replace(/^['=]+/, "")));
    const id = get("id"), amount = num(get("amount")), paid = toIso(get("date")), status = get("status");
    if (!id || !amount || amount <= 0 || !paid || (status && !OK_STATUS.test(norm(status)))) { skipped++; continue; }
    const all: Dict = Object.fromEntries(rows[0].map((h, i) => [h.trim(), (r[i] ?? "").trim()]).filter(([h, v]) => h && v));
    let notes: Dict = fields(all, /^(udf\d+|merchant_?param\d|param_?value\d)$/i);
    for (const [h, v] of Object.entries(all)) {
      if (!/^(notes|order_?tags)$/i.test(h)) continue;
      try { const j = JSON.parse(String(v)) as unknown; notes = { ...notes, ...(isObj(j) ? j : { [h]: v }) }; } catch { notes = { ...notes, [h]: v }; }
    }
    for (const [h, v] of Object.entries(all)) if (/admission|roll.?(no|number)|enrol|student.?(id|no)/i.test(h)) notes[h] = v;
    const fee = num(get("fee")), tax = num(get("tax")), refunded = num(get("refunded"));
    // Razorpay's "fee" already includes its "tax"; the others give the charge and the tax apart
    const total = head.includes("fee") ? fee : sum(fee, tax);
    records.push(record({
      id, order_id: get("order"), amount, currency: "INR", status: status ?? "success", paid_at: paid, method: get("method"), fee: total,
      payer: { name: get("name"), email: get("email"), phone: get("phone") },
      detail: {
        payment: pick({ "Payment id": id, "Order id": get("order"), "Status": status, "Amount": amount, "Created": paid }),
        method: pick({ "Method": get("method") }),
        payer: pick({ "Name": get("name"), "Email": get("email"), "Phone": get("phone") }),
        fees: pick({ "Gateway fee": total, "GST on fee": tax }),
        settlement: pick({ "Settlement id": get("settlement"), "UTR": get("utr"), "Settled on": toIso(get("settled")), "Net settled amount": num(get("net")) }),
        refunds: refunded ? { summary: { "Amount refunded": refunded } } : {},
        notes,
      },
      source: "report", raw: all,
    }));
  }
  return { records, skipped, error: records.length ? null : "No successful payments found in the file." };
}
