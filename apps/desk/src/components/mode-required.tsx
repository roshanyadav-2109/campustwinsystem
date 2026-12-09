"use client";
import { useEffect } from "react";

// Mode-only required fields (owner, 9 Dec): a control with data-req-if="name=a|b" (or "name!=a") is required
// only while its form's control `name` has one of those values; the red star follows from the CSS rules.
// Synced on every change, focus, click and key in the page, so it is right before the browser checks the form.
function sync() {
  for (const el of Array.from(document.querySelectorAll<HTMLInputElement>("[data-req-if]"))) {
    const rule = el.dataset.reqIf ?? "";
    const neg = rule.includes("!=");
    const [name, list = ""] = rule.split(neg ? "!=" : "=");
    const ctl = el.form?.elements.namedItem(name);
    if (!ctl) continue;
    const val = ctl instanceof HTMLInputElement && ctl.type === "checkbox" ? (ctl.checked ? ctl.value || "on" : "") : (ctl as HTMLInputElement).value;
    const hit = list.split("|").includes(val);
    el.required = neg ? !hit : hit;
  }
}

export function ModeRequired() {
  useEffect(() => {
    sync();
    const kinds = ["change", "focusin", "pointerdown", "keydown"] as const;
    for (const k of kinds) document.addEventListener(k, sync, true);
    return () => { for (const k of kinds) document.removeEventListener(k, sync, true); };
  }, []);
  return null;
}
