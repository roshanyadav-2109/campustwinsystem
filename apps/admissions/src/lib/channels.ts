// Words for reports, tasks, messages, automation, scoring and lead feeds (package F). The database (1047) holds the same lists in its checks.
export const CHANNELS: [string, string][] = [["email", "Email"], ["sms", "SMS"], ["whatsapp", "WhatsApp"]];
export const CHANNEL_NAME: Record<string, string> = Object.fromEntries(CHANNELS);

export const EVENTS: [string, string][] = [
  ["received", "Application received"], ["offer", "Offer made"], ["waitlist", "Put on the waiting list"], ["accepted", "Offer accepted"],
  ["admitted", "Admitted"], ["reminder", "Reminder to finish the application"],
];
export const EVENT_NAME: Record<string, string> = Object.fromEntries(EVENTS);

export const OUTBOX_STATUS: Record<string, string> = {
  demo_not_sent: "Demo: kept here, never sent", waiting_sender: "Waiting for a provider", queued: "Going out", sending: "Sending", sent: "Sent",
  delivered: "Delivered", read: "Read", failed: "Failed", cancelled: "Cancelled",
};
export const OUTBOX_WHY: Record<string, string> = { bulk: "Sent to many", one: "One message", automation: "By a rule", event: "By itself" };
export const SEND_NOTE_DEMO = "Demo: messages are kept here and never sent.";
export const SEND_NOTE_LIVE = "Messages go out through the accounts in Settings, Connect your accounts. A channel with no provider keeps its messages here until one is switched on.";

export const PLACEHOLDERS = ["{{name}}", "{{first_name}}", "{{programme}}", "{{app_no}}", "{{offer_no}}", "{{institution}}", "{{link}}", "{{counsellor}}"];

export const CALL_DIRECTIONS: [string, string][] = [["out", "Outgoing"], ["in", "Incoming"], ["missed", "Missed"]];
export const DIRECTION_NAME: Record<string, string> = Object.fromEntries(CALL_DIRECTIONS);

export const SCORE_FIELDS: [string, string][] = [
  ["source_kind", "Kind of source"], ["source", "Source"], ["programme", "Programme code"], ["city", "City"], ["state", "State"],
  ["last_exam_pct", "Last exam percentage"], ["has_entrance", "Has an entrance score"], ["temperature", "Interest (hot, warm, cold)"],
  ["has_email", "Has an email"], ["attempts", "Number of calls"], ["utm_source", "utm_source"], ["utm_campaign", "utm_campaign"], ["visited", "Visited the campus"],
];
export const SCORE_FIELD_NAME: Record<string, string> = Object.fromEntries(SCORE_FIELDS);
export const SCORE_OPS: [string, string][] = [["is", "is"], ["is_not", "is not"], ["at_least", "is at least"], ["at_most", "is at most"], ["yes", "is yes"]];
export const SCORE_OP_NAME: Record<string, string> = Object.fromEntries(SCORE_OPS);

export const AUTO_TRIGGERS: [string, string][] = [
  ["new_untouched", "A new enquiry has not been contacted"], ["stage_idle", "An enquiry has sat in a stage"], ["followup_overdue", "A follow-up is overdue"],
  ["applied_no_fee", "Applied but the fee is not paid"], ["docs_returned", "Documents were sent back and not fixed"], ["offer_expiring", "An offer is about to expire"],
];
export const AUTO_TRIGGER_NAME: Record<string, string> = Object.fromEntries(AUTO_TRIGGERS);
export const AUTO_ACTIONS: [string, string][] = [["task", "Give a task to the counsellor"], ["message", "Send a message"], ["reassign", "Give it to another counsellor"], ["cold", "Mark it cold"]];
export const AUTO_ACTION_NAME: Record<string, string> = Object.fromEntries(AUTO_ACTIONS);

export const FEED_KINDS: [string, string][] = [
  ["meritto", "Meritto"], ["shiksha", "Shiksha"], ["collegedunia", "CollegeDunia"], ["collegedekho", "CollegeDekho"], ["careers360", "Careers360"],
  ["google_ads", "Google Ads lead forms"], ["meta_ads", "Meta (Facebook, Instagram) lead ads"], ["linkedin_ads", "LinkedIn Lead Gen"], ["zapier", "Zapier"], ["make", "Make"],
  ["landing", "Landing page"], ["telephony", "Telephony (calls)"], ["other", "Other"],
];
export const FEED_KIND_NAME: Record<string, string> = Object.fromEntries(FEED_KINDS);
export const MAPPING_FIELDS: [string, string][] = [
  ["full_name", "Name"], ["phone", "Mobile"], ["email", "Email"], ["city", "City"], ["state", "State"], ["programme_code", "Programme code"],
  ["external_id", "Their enquiry id"], ["utm_source", "utm_source"], ["utm_campaign", "utm_campaign"], ["note", "Note"],
  ["utm_medium", "utm_medium"], ["campaign_name", "Campaign name"], ["ad_id", "Ad id"], ["gclid", "Google click id (gclid)"],
];
/** Where each kind of feed posts, and what to tell the platform (1051). */
export function feedAddress(origin: string, kind: string, key: string): string {
  if (kind === "telephony") return `${origin}/api/calls/${key}`;
  if (kind === "meta_ads" || kind === "google_ads" || kind === "linkedin_ads") return `${origin}/api/feeds/${kind.replace("_ads", "")}/${key}`;
  return `${origin}/api/feeds/${key}`;
}
export const FEED_HOWTO: Record<string, string> = {
  meta_ads: "In your Meta app: Webhooks, Page, field leadgen. Callback URL = this address; Verify token = the key. Subscribe the page to the app, then save the page access token and app secret below. Each lead is read back from Meta.",
  google_ads: "In the Google Ads lead form: Webhook integration. Webhook URL = this address; Key = the secret you set on this feed (header name google-key). Use Send test data: test leads wait in Lead feed review.",
  linkedin_ads: "In your LinkedIn developer app: Webhooks, Lead Gen. Webhook URL = this address. Save the app's client secret (signatures) and an access token with lead permissions below. Leads LinkedIn cannot name wait in Lead feed review.",
  zapier: "In Zapier: Webhooks by Zapier, POST, payload type JSON, to this address. Send full_name, phone, email, city, programme_code and any utm_ fields.",
  make: "In Make: HTTP, Make a request, POST JSON to this address. Send full_name, phone, email, city, programme_code and any utm_ fields.",
};
export const MERITTO_MAPPING: Record<string, string> = { full_name: "name", phone: "mobile", email: "email", programme_code: "course", external_id: "lead_id" };

/** "3 min 20 sec" from seconds. */
export function talkTime(sec: number | null | undefined): string {
  if (sec == null) return "";
  const m = Math.floor(sec / 60), s = sec % 60;
  return m ? `${m} min${s ? ` ${s} sec` : ""}` : `${s} sec`;
}
