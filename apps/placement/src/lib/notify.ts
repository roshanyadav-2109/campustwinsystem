// Package E: the in-app bell. Email delivery is off for every institution until Eternity has a sender; messages are shown here.
export const EMAIL_OFF_NOTE = "Email delivery is off. Messages are shown in the app.";
export type Notice = { id: number; kind: string; ref: string | null; title: string; href: string | null; created_at: string; read_at: string | null };
