// Small drawn pieces of the dashboard: where an enquiry came from, faces, and the round action marks. Server-safe.

const PHONE = "M6.6 10.8c1.4 2.8 3.8 5.1 6.6 6.6l2.2-2.2c.3-.3.7-.4 1-.2 1.1.4 2.3.6 3.6.6.6 0 1 .4 1 1V20c0 .6-.4 1-1 1C10.6 21 3 13.4 3 4c0-.6.4-1 1-1h3.5c.6 0 1 .4 1 1 0 1.3.2 2.5.6 3.6.1.4 0 .7-.2 1L6.6 10.8z";
const PEOPLE = "M12 11a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4zM5.5 12a2.3 2.3 0 1 0 0-4.6 2.3 2.3 0 0 0 0 4.6zm13 0a2.3 2.3 0 1 0 0-4.6 2.3 2.3 0 0 0 0 4.6zM12 12.5c-3 0-5.5 1.9-5.5 4.7V19h11v-1.8c0-2.8-2.5-4.7-5.5-4.7zM5 13.2c-2 .1-3.5 1.4-3.5 3.4V18H5v-.8c0-1.5.5-2.9 1.4-3.9-.4-.1-.9-.1-1.4-.1zm14 0c-.5 0-1 0-1.4.1.9 1 1.4 2.4 1.4 3.9v.8h3.5v-1.4c0-2-1.5-3.3-3.5-3.4z";
const PERSON = "M12 11.5a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM12 13c-4 0-7.5 2.3-7.5 5.7V20.5h15v-1.8C19.5 15.3 16 13 12 13z";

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

/** The mark of a source: the company's logo when it is one we know, else a drawing of the kind (adm.source.kind). */
export function SourceMark({ kind, name, size = 18 }: { kind: string; name?: string; size?: number }) {
  const file = (name ? logoOf(name) : null) ?? KIND_LOGO[kind];
  if (file) return <Logo file={file} size={size} />;
  const p = { width: size, height: size, viewBox: "0 0 24 24", "aria-hidden": true, className: "shrink-0" } as const;
  switch (kind) {
    case "phone": return <svg {...p}><path fill="#16a765" d={PHONE} /></svg>;
    case "web_form": case "landing":
      return <svg {...p} fill="none" stroke="#2784ee" strokeWidth="1.7"><circle cx="12" cy="12" r="9.5" /><ellipse cx="12" cy="12" rx="4.2" ry="9.5" /><path d="M2.8 9h18.4M2.8 15h18.4" /></svg>;
    case "aggregator": case "agent": case "referral": return <svg {...p}><path fill="#6d3be8" d={PEOPLE} /></svg>;
    case "walk_in": return <svg {...p}><path fill="#2784ee" d={PERSON} /></svg>;
    case "fair": case "school_visit":
      return <svg {...p}><path fill="#f08a24" d="M12 3 1.5 8.5 12 14l8.5-4.45V16h2V8.5L12 3zM5.5 12.8v4c0 1.7 3 3.2 6.5 3.2s6.5-1.5 6.5-3.2v-4L12 16.2l-6.5-3.4z" /></svg>;
    case "email": return <svg {...p}><path fill="#fb4766" d="M2.5 5h19v.9L12 12.3 2.5 5.9V5zm0 3.3V19h19V8.3L12 14.7 2.5 8.3z" /></svg>;
    default: return <svg {...p} fill="#7d8496"><circle cx="5" cy="12" r="2.2" /><circle cx="12" cy="12" r="2.2" /><circle cx="19" cy="12" r="2.2" /></svg>;
  }
}

const TINTS = [["#efe8fd", "#6d3be8"], ["#e3effe", "#1f6fd6"], ["#e0f7ec", "#12875a"], ["#ffeedd", "#b8610e"], ["#ffe6eb", "#cf2747"]];
const seed = (s: string) => [...s].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7);

/** A student who enquired: no photo is taken at this point, so the first letter in a soft round. */
export function Letter({ name, size = 30 }: { name: string; size?: number }) {
  const [bg, ink] = TINTS[seed(name) % TINTS.length];
  return <span aria-hidden="true" className="inline-flex shrink-0 items-center justify-center rounded-full font-medium" style={{ width: size, height: size, background: bg, color: ink, fontSize: size * 0.42 }}>{name.trim().charAt(0).toUpperCase()}</span>;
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

const ROUND: Record<string, { bg: string; ink: string; d: string }> = {
  call: { bg: "#e3effe", ink: "#2784ee", d: PHONE },
  visit: { bg: "#efe8fd", ink: "#6d3be8", d: PERSON },
  email: { bg: "#e3effe", ink: "#2784ee", d: "M3 5h18v14H3V5zm2 3.2V17h14V8.2l-7 4.7-7-4.7zM6.3 7l5.7 3.7L17.7 7H6.3z" },
  note: { bg: "#fff0df", ink: "#d97a10", d: "M4 16.5V20h3.5L18 9.5 14.5 6 4 16.5zM20.4 7.1a1 1 0 0 0 0-1.4l-2.1-2.1a1 1 0 0 0-1.4 0l-1.5 1.5 3.5 3.5 1.5-1.5z" },
  stage: { bg: "#e0f7ec", ink: "#16a765", d: "M12.5 5l7 7-7 7-1.5-1.5 4.5-4.5H4v-2h11.5L11 6.5 12.5 5z" },
  assign: { bg: "#efe8fd", ink: "#6d3be8", d: PERSON },
  other: { bg: "#e3effe", ink: "#2784ee", d: "M7 2.5v2H3.5v16h17v-16H17v-2h-2v2H9v-2H7zM5.5 10h13v8.5h-13V10z" },
};
/** Round mark beside a follow-up. */
export function ActionMark({ kind, size = 34 }: { kind: string; size?: number }) {
  if (kind === "whatsapp") return <span className="inline-flex shrink-0 items-center justify-center rounded-full bg-[#e0f7ec]" style={{ width: size, height: size }}><SourceMark kind="whatsapp" size={size * 0.56} /></span>;
  const r = ROUND[kind] ?? ROUND.other;
  return <span className="inline-flex shrink-0 items-center justify-center rounded-full" style={{ width: size, height: size, background: r.bg }}><svg width={size * 0.5} height={size * 0.5} viewBox="0 0 24 24" aria-hidden="true"><path fill={r.ink} d={r.d} /></svg></span>;
}

const STAGE_TONE: Record<string, string> = {
  new: "bg-[#e8f2fe] text-[#1f6fd6]", contacted: "bg-[#f0e8fe] text-[#6430d8]", interested: "bg-[#e1f8ec] text-[#0f7f50]", visit_booked: "bg-[#fff0df] text-[#a8560a]",
  visited: "bg-[#fff0df] text-[#a8560a]", applied: "bg-[#e8f2fe] text-[#1f6fd6]", offered: "bg-[#f0e8fe] text-[#6430d8]", admitted: "bg-[#e1f8ec] text-[#0f7f50]", lost: "bg-[#ffe9ed] text-[#c1223f]",
};
export function StageChip({ stage, children }: { stage: string; children: React.ReactNode }) {
  return <span className={`inline-flex h-[26px] items-center whitespace-nowrap rounded-[5px] px-2.5 text-[12.5px] font-medium ${STAGE_TONE[stage] ?? STAGE_TONE.new}`}>{children}</span>;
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
