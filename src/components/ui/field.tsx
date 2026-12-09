import { cn } from "@/lib/utils";

const control =
  "h-8 w-full rounded-[6px] border border-[#d6d9d8] bg-white px-2.5 text-[14px] text-ink-900 placeholder:text-muted focus-visible:border-[#2a5ee0] focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-[#2a5ee0]/15"; // Semrush control

export function Label({ className, children, ...props }: React.LabelHTMLAttributes<HTMLLabelElement>) {
  return (
    <label className={cn("t-label mb-1 block", className)} {...props}>
      {children}
    </label>
  );
}

export function Field({ label, htmlFor, hint, children }: { label?: React.ReactNode; htmlFor?: string; hint?: string; children: React.ReactNode }) {
  return (
    <div>
      {label && <Label htmlFor={htmlFor}>{label}</Label>}
      {children}
      {hint && <p className="mt-1 text-[12px] text-muted">{hint}</p>}
    </div>
  );
}

export function Input({ className, ...props }: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input className={cn(control, className)} {...props} />;
}

export function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return <textarea className={cn(control, "h-auto min-h-20 py-2 leading-relaxed", className)} {...props} />;
}

export function Select({ className, children, ...props }: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select className={cn(control, "appearance-none bg-[right_0.6rem_center] bg-no-repeat pr-9 cursor-pointer", className)}
      style={{ backgroundImage: "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' viewBox='0 0 24 24' fill='none' stroke='%236b5b57' stroke-width='2'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E\")" }}
      {...props}
    >
      {children}
    </select>
  );
}
