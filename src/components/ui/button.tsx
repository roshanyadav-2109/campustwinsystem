import { cn } from "@/lib/utils";

type Variant = "primary" | "gold" | "subtle" | "ghost" | "danger";
type Size = "sm" | "md";

const variants: Record<Variant, string> = {
  primary: "bg-[#c8102e] text-white hover:bg-[#a50d26] border border-transparent", // brand crimson
  gold: "bg-[#c8102e] text-white hover:bg-[#a50d26] border border-transparent", // no gold any more
  subtle: "bg-white text-ink-900 hover:bg-[#f4f5f5] border border-[#d6d9d8]",
  ghost: "bg-transparent text-ink-700 hover:bg-[#ebecec] border border-transparent",
  danger: "bg-[#c2410c] text-white hover:opacity-90 border border-transparent",
};
const sizes: Record<Size, string> = {
  sm: "h-7 px-2.5 text-[14px] rounded-[6px] gap-1.5",
  md: "h-8 px-3 text-[14px] rounded-[6px] gap-2",
};

export function Button({
  variant = "primary",
  size = "md",
  className,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: Size }) {
  return (
    <button
      className={cn(
        "inline-flex items-center justify-center font-medium transition-colors disabled:opacity-50 disabled:pointer-events-none select-none",
        variants[variant],
        sizes[size],
        className,
      )}
      {...props}
    />
  );
}
