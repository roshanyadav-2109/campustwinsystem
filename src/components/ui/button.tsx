import { cn } from "@/lib/utils";

type Variant = "primary" | "gold" | "subtle" | "ghost" | "danger";
type Size = "sm" | "md";

// The look is in src/ui/kit.css (.kc-btn). primary: the one main step, red. subtle: side jobs, grey. ghost: leaving and
// cancelling, plain. danger: Delete on a page, grey words (give it a bin icon, drawn red); the red button is only in the
// question after it (ConfirmDialog in @/ui/kit). gold is an old name for primary.
export function Button({
  variant = "primary",
  size = "md",
  className,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: Size }) {
  return <button className={cn("kc-btn", `kc-btn-${variant === "gold" ? "primary" : variant}`, `kc-btn-${size}`, className)} {...props} />;
}
