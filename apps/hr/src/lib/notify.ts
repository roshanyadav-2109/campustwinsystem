import "server-only";

// Sending email and WhatsApp messages sits behind this small interface, so a real provider can be
// added later without touching the rest of the product. No provider is chosen yet and no keys exist:
// the only one here is "log", which sends nothing and records that the message was handled. The
// organisation's switch (off by default) lives in the database (hr.notify_setting); the database
// queues messages only when it is on.

export type OutMessage = { id: number; channel: "email" | "whatsapp"; address: string; subject: string; body: string };
export type SendResult = { ok: true; ref?: string } | { ok: false; error: string };

export interface NotifyProvider {
  /** Matches the value stored in hr.notify_setting.provider. */
  name: string;
  /** What the person sees in the settings list. */
  label: string;
  /** Channels it can carry. */
  channels: ReadonlyArray<OutMessage["channel"]>;
  send(message: OutMessage): Promise<SendResult>;
}

// Log only: nothing leaves the system. Useful to check who would be told what, before a real
// provider is connected. The message text is not written anywhere outside the database.
export const logProvider: NotifyProvider = {
  name: "log",
  label: "Log only (nothing is sent)",
  channels: ["email", "whatsapp"],
  async send(message) {
    return { ok: true, ref: `log-${message.id}` };
  },
};

// Add a real provider here once one is chosen (and allow its name in hr.notify_setting.provider).
const PROVIDERS: Record<string, NotifyProvider> = { [logProvider.name]: logProvider };

export const providerFor = (name: string | null | undefined): NotifyProvider | null => (name ? PROVIDERS[name] ?? null : null);
export const providerList = () => Object.values(PROVIDERS).map((p) => ({ name: p.name, label: p.label }));
