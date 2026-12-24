import { ArrowRightIcon } from "@/components/icons";
import { Sign } from "@/ui/marks";
import { cn } from "@/lib/utils";

export type Status = "up" | "watch" | "down" | "flat";

const cls = (status: Status) => `is-${status}`;

// A figure stays black; whether it is good or bad is carried by a solid arrow beside it: green up, red down.
// Two drawings: the arrow of the approved set on the dashboard, the older triangle on printed sheets (kit.css picks one).
export type Tone = "up" | "watch" | "down";

export function TrendArrow({ tone, size = 14, className }: { tone: Tone; size?: number; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="currentColor" aria-hidden className={cn("kc-arr", cls(tone), className)}>
      <path className="kc-arr-old" d={tone === "up" ? "M12 4 22 20H2z" : "M12 20 2 4h20z"} />
      <path className="kc-arr-new" d={tone === "up" ? "M12 3.6L18.8 11h-3.9v9H9.1v-9H5.2z" : "M12 20.4L5.2 13h3.9V4h5.8v9h3.9z"} stroke="currentColor" strokeWidth={1.8} strokeLinejoin="round" />
    </svg>
  );
}

// A change: "+7" up, "-4" down.
export function DeltaBadge({ value, className }: { value: number | null | undefined; className?: string }) {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return <span className={cn("text-muted tabular", className)}>—</span>;
  }
  const status: Status = value >= 2 ? "up" : value <= -2 ? "down" : value < 0 ? "watch" : "flat";
  const sign = value > 0 ? "+" : "";
  return (
    <span className={cn("kc-delta", cls(status), className)}>
      {status === "flat" ? <ArrowRightIcon size={12} /> : <TrendArrow tone={status} size={12} />}
      {sign}
      {value}
    </span>
  );
}

// The state of a thing. up: settled (green tick and the word). watch, down: someone must act (red mark and the word).
// flat: still open, or over (the word alone). No coloured pills on the dashboard.
export function StatusPill({
  status,
  children,
  className,
}: {
  status: Status;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <span className={cn("kc-pill", cls(status), className)}>
      {status !== "flat" && <Sign kind={status === "up" ? "ok" : "no"} size={18} />}
      {children}
    </span>
  );
}

const bandStatus: Record<string, Status> = {
  A1: "up", A2: "up", B1: "flat", B2: "flat", C1: "watch", C2: "watch", D: "down", E: "down",
};
export function BandChip({ band }: { band: string | null }) {
  if (!band) return <span className="text-muted">—</span>;
  return <span className={cn("kc-pill kc-band tabular", cls(bandStatus[band] ?? "flat"))}>{band}</span>;
}
