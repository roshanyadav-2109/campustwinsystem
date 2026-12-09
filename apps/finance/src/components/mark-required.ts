// A required control with no visible label (placeholder or aria-label only) cannot show the red asterisk the stylesheet
// puts after labels, so the asterisk goes into its placeholder (or the empty first option of a dropdown) instead.
// Controls in the cells of a table inside the form are left alone: their column header carries the asterisk.
export function markUnlabelled(form: HTMLFormElement) {
  for (const el of Array.from(form.elements)) {
    if (!(el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement) || !el.required) continue;
    if (el instanceof HTMLInputElement && ["hidden", "radio", "checkbox", "file", "submit", "button"].includes(el.type)) continue;
    const cell = el.closest("td, th");
    if ((cell && form.contains(cell)) || (el instanceof HTMLSelectElement ? false : el.readOnly)) continue;
    if (Array.from(el.labels ?? []).some((l) => l.offsetWidth > 2 && l.offsetHeight > 2)) continue;
    if (el instanceof HTMLSelectElement) {
      const first = el.options[0];
      if (first && first.value === "" && first.text && !first.text.endsWith(" *")) first.text += " *";
    } else if (el.placeholder && !el.placeholder.endsWith(" *")) el.placeholder += " *";
  }
}
