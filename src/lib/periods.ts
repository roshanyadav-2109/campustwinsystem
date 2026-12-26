// The time spans a dashboard card can show (owner, 26 Dec 2026): a small menu in the card replaces fixed words like
// "last 30 days". Shared by the server (which reads the choice) and the menu (which saves it).
export const PERIODS = [
  { key: "today", label: "Today", days: 1 },
  { key: "yesterday", label: "Yesterday", days: 1 },
  { key: "7", label: "Last 7 days", days: 7 },
  { key: "15", label: "Last 15 days", days: 15 },
  { key: "30", label: "Last 30 days", days: 30 },
] as const;
export type PeriodKey = (typeof PERIODS)[number]["key"];
export type Period = (typeof PERIODS)[number];
export const periodCookie = (card: string) => `ctp-${card}`;
export const isOneDay = (p: Period) => p.key === "today" || p.key === "yesterday";
