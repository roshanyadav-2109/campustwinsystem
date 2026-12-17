"use client";
import { useState } from "react";

// The enquiry's number: tap to call (phones and softphones open tel:), copy it, or open a WhatsApp chat (the counsellor's own app).
export function PhoneTools({ phone, label }: { phone: string; label: string }) {
  const [copied, setCopied] = useState(false);
  const intl = phone.length === 10 ? `91${phone}` : phone;
  return (
    <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1">
      <a href={`tel:+${intl}`} className="font-medium text-cx-link hover:underline">{label}</a>
      <button type="button" className="text-[12.5px] text-cx-muted hover:text-cx-text hover:underline"
        onClick={() => { navigator.clipboard?.writeText(`+${intl}`).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }).catch(() => {}); }}>
        {copied ? "Copied" : "Copy"}
      </button>
      <a href={`https://wa.me/${intl}`} target="_blank" rel="noopener noreferrer" className="text-[12.5px] text-cx-muted hover:text-cx-text hover:underline">WhatsApp</a>
    </span>
  );
}
