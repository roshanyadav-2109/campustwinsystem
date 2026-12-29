import { Pic } from "@/components/pic";
import type { PicName } from "@/lib/pictures";

/** One choice out of a few as pictures. Real radio buttons inside, so the keyboard, "required", saving and `ShowWhen` work as with a list. */
export function Picks({ name, label, options, value }: { name: string; label: string; options: { value: string; text: string; pic: PicName }[]; value: string }) {
  return (
    <fieldset>
      <legend className="mb-1.5 text-[13px] font-medium">{label}<span className="text-cx-bad" aria-hidden="true"> *</span></legend>
      <div className="grid grid-cols-4 gap-2 max-sm:grid-cols-3">
        {options.map((o) => (
          <label key={o.value} className="edge flex cursor-pointer flex-col items-center gap-1 rounded-lg bg-white px-1 pb-2 pt-2.5 text-center text-[12.5px] leading-4 transition-colors hover:bg-cx-hover has-[:checked]:border-cx-main has-[:checked]:bg-cx-sel has-[:checked]:font-medium has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-cx-main/50">
            <input type="radio" name={name} value={o.value} required defaultChecked={o.value === value} className="sr-only" /><Pic name={o.pic} size={40} />{o.text}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
