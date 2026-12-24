import { cn } from "@/lib/utils";
import { Icon } from "@/ui/icon";

// Form fields (src/ui/kit.css .kc-in): a grey field with its label above; white in a grey section. A required control gets
// its red star by itself (globals.css), from the `required` attribute.
export function Label({ className, children, ...props }: React.LabelHTMLAttributes<HTMLLabelElement>) {
  return (
    <label className={cn("t-label kc-label mb-1 block", className)} {...props}>
      {children}
    </label>
  );
}

/** error: the problem in words, saying what to do; shown under the field with a red mark. Give the control aria-invalid and aria-describedby={`${htmlFor}-error`}. */
export function Field({ label, htmlFor, hint, error, children }: { label?: React.ReactNode; htmlFor?: string; hint?: string; error?: string | null; children: React.ReactNode }) {
  return (
    <div>
      {label && <Label htmlFor={htmlFor}>{label}</Label>}
      {children}
      {error ? <p id={htmlFor && `${htmlFor}-error`} role="alert" className="kc-warn mt-2"><Icon name="warning-circle" size={18} />{error}</p>
        : hint && <p className="kc-hint">{hint}</p>}
    </div>
  );
}

export function Input({ className, ...props }: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input className={cn("kc-in", className)} {...props} />;
}

export function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return <textarea className={cn("kc-in", className)} {...props} />;
}

export function Select({ className, children, ...props }: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return <select className={cn("kc-in kc-sel", className)} {...props}>{children}</select>;
}
