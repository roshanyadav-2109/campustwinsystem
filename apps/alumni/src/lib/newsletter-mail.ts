import { renderEmail } from "@/lib/email-layout";

// The newsletter as an email (built, but sending is switched off: published newsletters only queue rows in alum.outbox).
export type NewsletterItem = { kind: string; id: number; title: string; line: string };
export function newsletterEmail(n: { subject: string; intro: string | null; items: NewsletterItem[] }, institution: { name: string; color?: string | null; address?: string | null }, url: string) {
  const paragraphs = [...(n.intro ? [n.intro] : []), ...n.items.map((i) => `${i.title}: ${i.line}`)];
  return renderEmail({ institution, preheader: n.intro?.slice(0, 120), heading: n.subject, paragraphs, button: { label: "Open the alumni network", url } });
}
