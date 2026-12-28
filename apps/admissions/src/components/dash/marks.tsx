// Small drawn pieces of the dashboard: where an enquiry came from, faces, and the round action marks. Server-safe.

import { Icon, type IconName } from "@/components/icons";

// The companies' own logos (public/logos), found by the name the office gave, else by the kind. Longest and most exact names first.
const LOGOS: [RegExp, string][] = [
  [/instagram/, "instagram-icon.svg"], [/whats ?app/, "whatsapp-icon.svg"], [/facebook/, "facebook.svg"], [/linkedin/, "linkedin-icon.svg"], [/youtube/, "youtube-icon.svg"], [/google/, "google-icon.svg"], [/\bmeta\b/, "meta-icon.svg"],
  [/shiksha/, "shiksha.png"], [/college ?dekho/, "collegedekho.png"], [/careers ?360/, "careers360.png"],
  [/exotel/, "exotel.png"], [/knowlarity/, "knowlarity.png"], [/my ?operator/, "myoperator.png"], [/twilio/, "twilio-icon.svg"], [/gupshup/, "gupshup.png"], [/interakt/, "interakt.png"], [/aisensy/, "aisensy.png"], [/msg ?91/, "msg91.svg"],
  [/\bses\b|amazon/, "aws-ses.svg"], [/sendgrid/, "sendgrid-icon.svg"], [/resend/, "resend.png"],
  [/razorpay/, "razorpay.png"], [/cashfree/, "cashfree.png"], [/payu/, "payu.png"], [/paytm/, "paytm.png"], [/instamojo/, "instamojo.png"], [/easebuzz/, "easebuzz.png"],
];
const KIND_LOGO: Record<string, string> = { ad_google: "google-icon.svg", ad_meta: "facebook.svg", whatsapp: "whatsapp-icon.svg" };
export const logoOf = (name: string) => LOGOS.find(([r]) => r.test(name.toLowerCase()))?.[1] ?? null;
export function Logo({ file, size = 18 }: { file: string; size?: number }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={`/logos/${file}`} alt="" width={size} height={size} className="shrink-0 object-contain" style={{ width: size, height: size }} />;
}

const KIND_ICON: Record<string, [IconName, string]> = {
  phone: ["phone-fill", "#16a765"], web_form: ["globe", "#3b63ea"], landing: ["globe", "#3b63ea"], aggregator: ["people-fill", "#6d3be8"], agent: ["people-fill", "#6d3be8"], referral: ["people-fill", "#6d3be8"],
  walk_in: ["person-fill", "#3b63ea"], fair: ["cap-fill", "#f08a24"], school_visit: ["cap-fill", "#f08a24"], email: ["mail-fill", "#fb4766"], other: ["file", "#7d8496"],
};
/** The mark of a source: the company's logo when it is one we know, else an icon of the kind (adm.source.kind). */
export function SourceMark({ kind, name, size = 18 }: { kind: string; name?: string; size?: number }) {
  const file = (name ? logoOf(name) : null) ?? KIND_LOGO[kind];
  if (file) return <Logo file={file} size={size} />;
  const [icon, ink] = KIND_ICON[kind] ?? KIND_ICON.other;
  return <span aria-hidden="true" className="inline-flex shrink-0" style={{ color: ink }}><Icon name={icon} size={size} /></span>;
}

const TINTS = [["#efe8fd", "#6d3be8"], ["#e4eafe", "#2b4fd8"], ["#e0f7ec", "#12875a"], ["#ffeedd", "#b8610e"], ["#ffe6eb", "#cf2747"]];
const seed = (s: string) => [...s].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7);

/** A student who enquired: no photo is taken at this point, so the first letter in a soft SQUARE (students square, colleagues round: owner, 28 Dec 2026). */
export function Letter({ name, size = 30 }: { name: string; size?: number }) {
  const [bg, ink] = TINTS[seed(name) % TINTS.length];
  return <span aria-hidden="true" className="inline-flex shrink-0 items-center justify-center rounded-[5px] font-medium" style={{ width: size, height: size, background: bg, color: ink, fontSize: size * 0.42 }}>{name.trim().charAt(0).toUpperCase()}</span>;
}

/** A colleague: their own photo when there is one, or the same plain drawn person for everyone (only the shirt colour changes). */
export function Face({ name, photo, size = 26 }: { name: string; photo?: string | null; size?: number }) {
  // eslint-disable-next-line @next/next/no-img-element
  if (photo && /^https:\/\/lh\d\.googleusercontent\.com\//.test(photo)) return <img src={photo} alt="" referrerPolicy="no-referrer" width={size} height={size} className="shrink-0 rounded-full object-cover" style={{ width: size, height: size }} />;
  const [bg, shirt] = TINTS[seed(name) % TINTS.length];
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden="true" className="shrink-0 rounded-full">
      <rect width="40" height="40" fill={bg} />
      <path d="M6 40c0-8 6-12.5 14-12.5S34 32 34 40z" fill={shirt} />
      <path d="M16 23h8v5.5c0 2-1.8 3.2-4 3.2s-4-1.2-4-3.2z" fill="#e2a27c" />
      <ellipse cx="20" cy="18" rx="7" ry="8" fill="#f2bb96" />
      <path d="M12.2 18.5C11 10.5 14.5 7 20 7s9 3.5 7.8 11.5c-.9-3-2.3-4.7-4-5.6-2.6 1.3-6 1.5-8.2.8-1.7 1-2.7 2.5-3.4 4.8z" fill="#20222e" />
    </svg>
  );
}

const ROUND: Record<string, { bg: string; ink: string; icon: IconName }> = {
  call: { bg: "#e4eafe", ink: "#3b63ea", icon: "phone-fill" }, visit: { bg: "#efe8fd", ink: "#6d3be8", icon: "person-fill" }, email: { bg: "#e4eafe", ink: "#3b63ea", icon: "mail-fill" }, note: { bg: "#fff0df", ink: "#d97a10", icon: "pencil-fill" },
  sms: { bg: "#e0f5f2", ink: "#12897b", icon: "chats" }, stage: { bg: "#e0f7ec", ink: "#16a765", icon: "arrow-right" }, assign: { bg: "#efe8fd", ink: "#6d3be8", icon: "person-fill" }, other: { bg: "#e4eafe", ink: "#3b63ea", icon: "calendar-fill" },
};
/** Round mark beside a follow-up. */
export function ActionMark({ kind, size = 34 }: { kind: string; size?: number }) {
  if (kind === "whatsapp") return <span className="inline-flex shrink-0 items-center justify-center rounded-full bg-[#e0f7ec]" style={{ width: size, height: size }}><SourceMark kind="whatsapp" size={size * 0.56} /></span>;
  const r = ROUND[kind] ?? ROUND.other;
  return <span className="inline-flex shrink-0 items-center justify-center rounded-full" style={{ width: size, height: size, background: r.bg, color: r.ink }}><Icon name={r.icon} size={size * 0.5} /></span>;
}

export const STAGE_TONE: Record<string, string> = {
  new: "bg-[#e9eefe]", contacted: "bg-[#f0e8fe]", interested: "bg-[#e1f8ec]", visit_booked: "bg-[#fff0df]",
  visited: "bg-[#fff0df]", applied: "bg-[#e9eefe]", offered: "bg-[#f0e8fe]", admitted: "bg-[#e1f8ec]", lost: "bg-[#ffe9ed]",
};
export function StageChip({ stage, children }: { stage: string; children: React.ReactNode }) {
  return <span className={`inline-flex h-[26px] items-center whitespace-nowrap rounded-[5px] px-2.5 text-[12.5px] font-medium text-cx-text ${STAGE_TONE[stage] ?? STAGE_TONE.new}`}>{children}</span>;
}

/** Half-round dial, 0 to 100. */
export function Dial({ value }: { value: number }) {
  const v = Math.max(0, Math.min(100, value)), len = Math.PI * 30;
  const ink = v >= 70 ? "#22c55e" : v >= 40 ? "#f5b52e" : "#fb4766";
  return (
    <svg width="76" height="44" viewBox="0 0 76 44" role="img" aria-label={`${v} out of 100`} className="shrink-0">
      <path d="M8 40a30 30 0 0 1 60 0" fill="none" stroke="#e6e8ee" strokeWidth="9" />
      <path d="M8 40a30 30 0 0 1 60 0" fill="none" stroke={ink} strokeWidth="9" strokeDasharray={`${(len * v) / 100} ${len}`} />
      <text x="38" y="40" textAnchor="middle" fontSize="14" fontWeight="600" fill="#14161f">{v}</text>
    </svg>
  );
}
