// The providers an institution can connect (1049, 1050), with the words for each field. The database (adm._conn_fields) holds the same
// field lists and decides; this is only the screen. Secret fields are write-only: the screen shows the last 4 characters it was told.
export type ConnField = { name: string; label: string; secret?: boolean; hint?: string; placeholder?: string; need?: boolean };
export type Provider = { id: string; channel: "email" | "sms" | "whatsapp" | "calls"; label: string; note: string; fields: ConnField[] };

export const CHANNEL_TITLE: Record<string, string> = { email: "Email", sms: "SMS", whatsapp: "WhatsApp Business", calls: "Calling (IVR and cloud telephony)" };

export const PROVIDERS: Provider[] = [
  { id: "smtp", channel: "email", label: "SMTP (your own mail server, Google Workspace, Microsoft 365, Zoho)", note: "Port 465 uses TLS; 587 and 2525 use STARTTLS.",
    fields: [{ name: "host", label: "Server", placeholder: "smtp.gmail.com", need: true }, { name: "port", label: "Port", placeholder: "587", need: true },
      { name: "username", label: "User name", need: true }, { name: "password", label: "Password or app password", secret: true, need: true },
      { name: "from_email", label: "From address", placeholder: "admissions@yourcollege.edu.in", need: true }, { name: "from_name", label: "From name" }] },
  { id: "ses", channel: "email", label: "Amazon SES", note: "The from address must be verified in SES.",
    fields: [{ name: "region", label: "Region", placeholder: "ap-south-1", need: true }, { name: "access_key_id", label: "Access key id", secret: true, need: true },
      { name: "secret_access_key", label: "Secret access key", secret: true, need: true }, { name: "from_email", label: "From address", need: true }, { name: "from_name", label: "From name" }] },
  { id: "resend", channel: "email", label: "Resend", note: "The from address must be on a domain verified in Resend.",
    fields: [{ name: "api_key", label: "API key", secret: true, need: true }, { name: "from_email", label: "From address", need: true }, { name: "from_name", label: "From name" }] },
  { id: "sendgrid", channel: "email", label: "SendGrid", note: "The from address must be a verified sender in SendGrid.",
    fields: [{ name: "api_key", label: "API key", secret: true, need: true }, { name: "from_email", label: "From address", need: true }, { name: "from_name", label: "From name" }] },

  { id: "msg91", channel: "sms", label: "MSG91", note: "India DLT: the 6-character sender id (header) and your entity id; each SMS template carries its DLT template id.",
    fields: [{ name: "authkey", label: "Auth key", secret: true, need: true }, { name: "sender_id", label: "DLT sender id (header)", placeholder: "ABCCLG", need: true },
      { name: "pe_id", label: "DLT entity id (PE ID)", need: true }, { name: "route", label: "Route", placeholder: "4 (transactional)" }] },
  { id: "twilio", channel: "sms", label: "Twilio SMS", note: "For SMS to India through Twilio, DLT registration is still needed with Twilio.",
    fields: [{ name: "account_sid", label: "Account SID", need: true }, { name: "auth_token", label: "Auth token", secret: true, need: true },
      { name: "from", label: "From number (+E.164) or Messaging Service SID", need: true }] },
  { id: "gupshup", channel: "sms", label: "Gupshup (Enterprise SMS)", note: "India DLT: sender id and entity id; each SMS template carries its DLT template id.",
    fields: [{ name: "userid", label: "User id", need: true }, { name: "password", label: "Password", secret: true, need: true },
      { name: "sender_id", label: "DLT sender id (header)", need: true }, { name: "pe_id", label: "DLT entity id (PE ID)", need: true }] },
  { id: "kaleyra", channel: "sms", label: "Kaleyra", note: "India DLT: sender id and entity id; each SMS template carries its DLT template id.",
    fields: [{ name: "sid", label: "Account SID", need: true }, { name: "api_key", label: "API key", secret: true, need: true },
      { name: "sender_id", label: "DLT sender id (header)", need: true }, { name: "pe_id", label: "DLT entity id (PE ID)" }] },

  { id: "meta_wa", channel: "whatsapp", label: "WhatsApp Cloud API (Meta)", note: "Outside 24 hours of the person's last message only approved templates arrive: put the template name on each WhatsApp template.",
    fields: [{ name: "phone_number_id", label: "Phone number id", need: true }, { name: "waba_id", label: "WhatsApp business account id" },
      { name: "token", label: "Permanent access token", secret: true, need: true }, { name: "app_secret", label: "App secret (optional)", secret: true },
      { name: "language", label: "Template language", placeholder: "en" }] },
  { id: "gupshup_wa", channel: "whatsapp", label: "Gupshup WhatsApp", note: "Put the Gupshup template id on each WhatsApp template.",
    fields: [{ name: "api_key", label: "API key", secret: true, need: true }, { name: "source_number", label: "WhatsApp number", need: true },
      { name: "app_name", label: "App name", need: true }, { name: "language", label: "Template language", placeholder: "en" }] },
  { id: "interakt", channel: "whatsapp", label: "Interakt", note: "Approved templates only: put the template name on each WhatsApp template.",
    fields: [{ name: "api_key", label: "Secret key", secret: true, need: true }, { name: "language", label: "Template language", placeholder: "en" }] },
  { id: "aisensy", channel: "whatsapp", label: "AiSensy", note: "Make one API campaign per template in AiSensy and put the campaign name on the WhatsApp template.",
    fields: [{ name: "api_key", label: "API key", secret: true, need: true }] },
  { id: "twilio_wa", channel: "whatsapp", label: "Twilio WhatsApp", note: "Use Content template ids (HX...) for messages outside 24 hours.",
    fields: [{ name: "account_sid", label: "Account SID", need: true }, { name: "auth_token", label: "Auth token", secret: true, need: true },
      { name: "from", label: "WhatsApp sender (+E.164)", need: true }] },

  { id: "exotel", channel: "calls", label: "Exotel", note: "Call events: set the delivery address as the status callback / passthru applet. Click-to-call needs the API key and token.",
    fields: [{ name: "account_sid", label: "Account SID" }, { name: "subdomain", label: "API address", placeholder: "api.exotel.com" }, { name: "caller_id", label: "ExoPhone (caller id)" },
      { name: "api_key", label: "API key" }, { name: "api_token", label: "API token", secret: true }] },
  { id: "knowlarity", channel: "calls", label: "Knowlarity", note: "Call events: add the delivery address as a webhook in SuperReceptionist. Click-to-call needs the API key and authorization.",
    fields: [{ name: "k_number", label: "Knowlarity number" }, { name: "caller_id", label: "Caller id" }, { name: "api_key", label: "x-api-key", secret: true },
      { name: "auth_token", label: "Authorization key", secret: true }] },
  { id: "ozonetel", channel: "calls", label: "Ozonetel (CloudAgent)", note: "Call events: set the delivery address as the call-back URL. Click-to-call dials through the counsellor's agent id.",
    fields: [{ name: "username", label: "User name" }, { name: "campaign", label: "Campaign name" }, { name: "api_key", label: "API key", secret: true }] },
  { id: "myoperator", channel: "calls", label: "MyOperator", note: "Call events: add the delivery address as a webhook. Click-to-call needs the OBD API key and secret token.",
    fields: [{ name: "company_id", label: "Company id" }, { name: "public_ivr_id", label: "Public IVR id" }, { name: "api_key", label: "x-api-key", secret: true },
      { name: "secret_token", label: "Secret token", secret: true }] },
  { id: "twilio_voice", channel: "calls", label: "Twilio Voice", note: "Click-to-call rings the counsellor first, then the enquiry. Status callbacks come to the delivery address.",
    fields: [{ name: "account_sid", label: "Account SID" }, { name: "auth_token", label: "Auth token", secret: true }, { name: "from", label: "Twilio number (+E.164)" }] },
];
export const PROVIDER_BY_ID: Record<string, Provider> = Object.fromEntries(PROVIDERS.map((p) => [p.id, p]));

export type Connector = {
  id: number; channel: string; provider: string; label: string; config: Record<string, string>; hints: Record<string, string>; is_active: boolean;
  rate_per_min: number; daily_cap: number | null; tested_at: string | null; tested_ok: boolean | null; test_note: string | null; status_key: string; feed_id: number | null;
  sent_7d: number; failed_7d: number;
};
