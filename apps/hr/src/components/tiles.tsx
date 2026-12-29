/** One choice out of a few, as tiles with a picture instead of a list. Real radio buttons inside, so keyboard, "required" and saving work as usual. */
export function Tiles({ name, label, options, defaultValue }: { name: string; label: string; options: [value: string, text: string, mark: React.ReactNode][]; defaultValue?: string }) {
  return (
    <fieldset>
      <legend className="mb-2 text-[14px]">{label}<span className="text-cx-bad" aria-hidden="true"> *</span></legend>
      <div className="grid grid-cols-3 gap-2.5">
        {options.map(([v, t, mark]) => (
          <label key={v} className="flex cursor-pointer flex-col items-center gap-2 rounded-lg border border-cx-edge bg-white px-2 py-3 text-[13.5px] hover:bg-cx-hover has-[:checked]:border-cx-main has-[:checked]:bg-[#e9f9f0] has-[:checked]:font-medium has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-cx-main/40">
            <input type="radio" name={name} value={v} required defaultChecked={v === defaultValue} className="sr-only" />{mark}{t}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
