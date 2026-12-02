"use client";
import { useEffect } from "react";

// Type-ahead for every long drop-down (parties, accounts, ledgers): any <select> with at least MIN options gets a
// search box in its place. The real select stays in the form (hidden from sight), so the value that is sent, React's
// control of it and the browser's "required" check all work as before; picking a match sets the select and fires its
// change event. Mounted once in the page frame; nothing is read from the server.
const MIN = 12;
const DONE = "data-typeahead";

function enhance(sel: HTMLSelectElement) {
  if (sel.hasAttribute(DONE) || sel.multiple || sel.options.length < MIN || sel.dataset.plain !== undefined) return;
  sel.setAttribute(DONE, "1");
  const box = document.createElement("div");
  // the box takes the select's own width (w-full in forms, a fixed width in filter bars)
  const widths = sel.className.match(/(^|\s)((?:sm:|md:|lg:)?(?:w-|max-w-|min-w-)\S+)/g)?.map((x) => x.trim()) ?? [];
  box.className = "relative " + (widths.length && !widths.includes("w-auto") ? widths.join(" ") : "min-w-[14rem]");
  box.setAttribute("data-typeahead-box", "");
  const input = document.createElement("input");
  input.type = "text";
  input.autocomplete = "off";
  input.className = sel.className.replace(/\bmb-\d+\b/g, "") + " w-full";
  input.setAttribute("role", "combobox");
  input.setAttribute("aria-expanded", "false");
  input.setAttribute("aria-autocomplete", "list");
  const label = sel.getAttribute("aria-label") || (sel.id ? document.querySelector(`label[for="${sel.id}"]`)?.textContent : null);
  if (label) input.setAttribute("aria-label", label);
  input.placeholder = "Type to search";
  if (sel.disabled) input.disabled = true;
  const list = document.createElement("ul");
  list.setAttribute("role", "listbox");
  list.className = "absolute left-0 right-0 z-40 mt-1 max-h-64 overflow-y-auto rounded-md border border-cx-line bg-cx-card py-1 text-[13.5px] text-cx-text shadow-[0_8px_24px_rgba(0,0,0,0.12)]";
  list.hidden = true;
  box.append(input, list);
  // keep the select in the form and in the tab order's place for validation, but out of sight
  sel.style.cssText += ";position:absolute;width:1px;height:1px;opacity:0;pointer-events:none;";
  sel.tabIndex = -1;
  sel.insertAdjacentElement("afterend", box);
  if (sel.id) { input.id = sel.id + "-search"; document.querySelector(`label[for="${sel.id}"]`)?.setAttribute("for", input.id); }

  let active = 0, shown: HTMLOptionElement[] = [];
  const text = () => { const o = sel.selectedOptions[0]; return o && o.value !== "" ? o.textContent ?? "" : ""; };
  const sync = () => { if (document.activeElement !== input) input.value = text(); input.disabled = sel.disabled; };
  const close = () => { list.hidden = true; input.setAttribute("aria-expanded", "false"); };
  const choose = (o: HTMLOptionElement) => {
    const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!;
    set.call(sel, o.value);
    sel.dispatchEvent(new Event("change", { bubbles: true }));
    sel.dispatchEvent(new Event("input", { bubbles: true }));
    input.value = o.value === "" ? "" : o.textContent ?? "";
    close();
  };
  const render = () => {
    const words = input.value.toLowerCase().split(/\s+/).filter(Boolean);
    const all = Array.from(sel.options).filter((o) => !o.disabled);
    shown = all.filter((o) => { const t = (o.textContent ?? "").toLowerCase(); return words.every((w) => t.includes(w)); }).slice(0, 60);
    active = Math.min(active, Math.max(0, shown.length - 1));
    list.replaceChildren(...(shown.length ? shown.map((o, i) => {
      const li = document.createElement("li");
      li.setAttribute("role", "option");
      li.textContent = o.textContent || "(none)";
      li.className = "cursor-pointer px-3 py-2 sm:py-1.5 " + (i === active ? "bg-cx-raised" : "hover:bg-cx-raised");
      li.addEventListener("mousedown", (e) => { e.preventDefault(); choose(o); });
      return li;
    }) : [Object.assign(document.createElement("li"), { textContent: "Nothing matches", className: "px-3 py-1.5 text-cx-muted" })]));
    list.hidden = false;
    input.setAttribute("aria-expanded", "true");
  };
  input.addEventListener("focus", () => { input.select(); active = Math.max(0, Array.from(sel.options).filter((o) => !o.disabled).indexOf(sel.selectedOptions[0])); render(); });
  input.addEventListener("input", () => { active = 0; render(); });
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") { e.preventDefault(); active = Math.min(active + 1, shown.length - 1); render(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); active = Math.max(active - 1, 0); render(); }
    else if (e.key === "Enter") { if (!list.hidden && shown[active]) { e.preventDefault(); choose(shown[active]); } }
    else if (e.key === "Escape") { close(); input.value = text(); }
  });
  input.addEventListener("blur", () => { close(); input.value = text(); });
  sel.addEventListener("change", sync);
  sel.form?.addEventListener("reset", () => setTimeout(sync, 0));
  sync();
}

export function SelectSearch() {
  useEffect(() => {
    const scan = () => {
      document.querySelectorAll<HTMLSelectElement>("main select").forEach(enhance);
      // a select React removed (a deleted line) leaves its search box behind: tidy it away
      document.querySelectorAll<HTMLElement>("[data-typeahead-box]").forEach((b) => {
        const prev = b.previousElementSibling;
        if (!(prev instanceof HTMLSelectElement)) b.remove();
      });
      // React may change the options or the value without a change event: keep the text in step
      document.querySelectorAll<HTMLSelectElement>(`select[${DONE}]`).forEach((s) => {
        const b = s.nextElementSibling, i = b?.querySelector("input");
        if (i && document.activeElement !== i) { const o = s.selectedOptions[0]; i.value = o && o.value !== "" ? o.textContent ?? "" : ""; i.disabled = s.disabled; }
      });
    };
    scan();
    let t: ReturnType<typeof setTimeout> | undefined;
    const mo = new MutationObserver(() => { clearTimeout(t); t = setTimeout(scan, 50); });
    mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["value", "disabled"] });
    return () => { mo.disconnect(); clearTimeout(t); };
  }, []);
  return null;
}
