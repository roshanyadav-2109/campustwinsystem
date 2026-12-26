"use client";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { ShellIcon } from "@/ui/shell-icons";
import { Icon } from "@/ui/icon";
import { useT } from "@/i18n/provider";
import { quickSearch } from "@/app/dashboard/search/actions";
import type { SearchGroup } from "@/lib/data/search";
import { rank } from "@/lib/search/match";
import { suggested, type SearchEntry } from "@/lib/search/catalogue";
import { NoMatch, SearchMenu, menuKey, rowsOf, type MenuGroup, type MenuRow } from "@/ui/search-menu";
import { entryTarget, hitRow, useGo, useSearchIndex, type Target } from "@/components/search-context";

// The top-bar search. Pages and jobs show at once (they are worked out in the browser); students, staff, classes and
// notices follow from the server after a short pause. Arrow keys move, Enter opens, Escape closes; "/" or Ctrl+K from
// anywhere. On a phone it opens as a full screen.
const PHONE = "(max-width: 639px)";
function onPhoneChange(cb: () => void) {
  const mq = window.matchMedia(PHONE);
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
}

// the last five things opened, kept in this browser for this person
type Saved = Omit<Target, "newTab"> & { newTab?: boolean };
const readRecent = (key: string): Saved[] => { try { const v = JSON.parse(localStorage.getItem(key) ?? "[]"); return Array.isArray(v) ? v.slice(0, 5) : []; } catch { return []; } };
const writeRecent = (key: string, list: Saved[]) => { try { localStorage.setItem(key, JSON.stringify(list)); } catch { /* storage unavailable */ } };

const LABELS: Record<SearchGroup["key"], string> = { students: "Students", staff: "Staff", sections: "Classes", notices: "Notices" };

export function SearchBox({ placeholder, who }: { placeholder: string; /** whose recent searches these are */ who: string }) {
  const t = useT();
  const onPhone = useSyncExternalStore(onPhoneChange, () => window.matchMedia(PHONE).matches, () => false);
  const hint = onPhone ? t("x.searchShort") : placeholder;
  const open_ = useGo();
  const { entries, role } = useSearchIndex();
  const [q, setQ] = useState("");
  const [records, setRecords] = useState<{ q: string; groups: SearchGroup[] }>({ q: "", groups: [] });
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState<number | null>(null);
  const [recent, setRecent] = useState<Saved[]>([]);
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const sheetInput = useRef<HTMLInputElement>(null);
  const seq = useRef(0);
  const key = `ct-search-recent:${who}`;
  const term = q.trim();

  useEffect(() => {
    if (term.length < 2) return;
    const mine = ++seq.current;
    const id = setTimeout(() => {
      quickSearch(term).then((groups) => { if (mine === seq.current) setRecords({ q: term, groups }); })
        .catch(() => { if (mine === seq.current) setRecords({ q: term, groups: [] }); });
    }, 250);
    return () => clearTimeout(id);
  }, [term]);

  const show = () => { if (!open) { setRecent(readRecent(key)); setOpen(true); setChosen(null); } };
  const close = () => { setOpen(false); setChosen(null); input.current?.blur(); };
  const type = (v: string) => { setQ(v); setChosen(null); setOpen(true); };

  useEffect(() => {
    if (onPhone) return;
    const away = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, [onPhone]);

  // "/" or Ctrl+K (Cmd+K) puts the cursor in search from anywhere, unless the person is typing in a field
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const typing = !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
      if ((e.key.toLowerCase() === "k" && (e.ctrlKey || e.metaKey)) || (e.key === "/" && !typing && !e.ctrlKey && !e.metaKey && !e.altKey)) {
        e.preventDefault();
        input.current?.focus();
        setRecent(readRecent(key));
        setOpen(true);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [key]);

  function go(target: Target) {
    const list = [target, ...readRecent(key).filter((r) => r.id !== target.id)].slice(0, 5);
    writeRecent(key, list);
    close(); setQ("");
    open_(target);
  }
  // the all-results page is not open to management and transport logins: they are not offered it
  const full = role !== "management" && role !== "transport";
  const all = (words: string) => full && go({ id: `q:${words.toLowerCase()}`, title: words, hint: "All results", href: `/dashboard/search?q=${encodeURIComponent(words)}`, icon: "magnifying-glass", tone: "plain" });

  const top = useMemo(() => suggested(role, entries), [role, entries]);
  const found = useMemo(() => (term ? rank(term, entries) : []), [term, entries]);
  const entryRow = (e: SearchEntry, prefix = ""): MenuRow => ({ id: prefix + e.id, title: e.title, hint: e.hint, icon: e.icon, tone: e.kind, onPick: () => go(entryTarget(e)) });

  let groups: MenuGroup[];
  if (!term) {
    groups = [
      { key: "suggested", label: "Suggested for you", rows: top.map((e) => entryRow(e, "s:")) },
      { key: "recent", label: "Recent", action: { label: "Clear", onClick: () => { writeRecent(key, []); setRecent([]); } },
        rows: recent.map((r, i) => ({ id: `recent-${i}`, title: r.title, hint: r.hint, icon: r.icon, tone: r.tone, onPick: () => go(r) })) },
    ];
  } else {
    const actions = found.filter((e) => e.kind === "do").slice(0, 5);
    const pages = found.filter((e) => e.kind === "go").slice(0, 5);
    const server = records.q === term ? records.groups : [];
    groups = [
      { key: "do", label: "Do", rows: actions.map((e) => entryRow(e)) },
      { key: "go", label: "Go to", rows: pages.map((e) => entryRow(e)) },
      ...server.map((g) => ({
        key: g.key, label: LABELS[g.key],
        rows: [...g.hits.slice(0, 5).map((h, i) => hitRow(g.key, h, i, go)),
          ...(full && g.hits.length > 5 ? [{ id: `${g.key}-all`, title: `See all ${LABELS[g.key].toLowerCase()}`, icon: "arrow-right" as const, onPick: () => all(term) }] : [])],
      })),
    ];
  }
  const rows = rowsOf(groups);
  const active = chosen !== null ? Math.min(chosen, rows.length - 1) : term && rows.length ? 0 : -1;
  const loading = term.length >= 2 && records.q !== term ? "Looking for people, classes and notices" : null;

  function onKey(e: React.KeyboardEvent<HTMLInputElement>) {
    if (!open && (e.key === "ArrowDown" || e.key === "Enter")) { show(); return; }
    if (menuKey(e, rows, active, setChosen, close)) return;
    if (e.key === "Enter") { e.preventDefault(); if (term.length >= 2) all(term); }
  }

  const menu = (
    <SearchMenu id="ct-search-list" groups={groups} query={term} active={active} setActive={setChosen} loading={loading}
      empty={term
        ? <NoMatch q={term} suggestions={top.slice(0, 3).map((e) => e.title)} onSuggest={type} onAll={full && term.length >= 2 ? () => all(term) : undefined} />
        : <div className="sm-line">Type a name, a page, or what you want to do</div>} />
  );
  const field = (ref: React.RefObject<HTMLInputElement | null>, props: React.InputHTMLAttributes<HTMLInputElement>) => (
    <input ref={ref} value={q} onChange={(e) => type(e.target.value)} onKeyDown={onKey} placeholder={hint} aria-label={placeholder}
      autoComplete="off" spellCheck={false} enterKeyHint="search" role="combobox" aria-expanded={open} aria-controls="ct-search-list" aria-autocomplete="list"
      aria-activedescendant={open && rows[active] ? `ct-search-list-${rows[active].id}` : undefined} {...props} />
  );

  return (
    <div ref={box} className="sh-find relative w-full max-w-[720px]">
      <div className="sh-field flex h-12 items-center gap-3 rounded-full border border-transparent bg-[var(--ct-paper,#f5f6f8)] px-5 text-[var(--ct-muted,#77777f)] transition-colors focus-within:border-[var(--ct-line-strong,#d3d6dc)] focus-within:bg-white">
        <ShellIcon name="magnifying-glass" size={18} className="shrink-0" />
        {field(input, { onFocus: show, onClick: show, "aria-keyshortcuts": "/ Control+K",
          onBlur: (e) => { if (!onPhone && !box.current?.contains(e.relatedTarget as Node)) setOpen(false); },
          className: "h-12 w-full bg-transparent text-[15px] text-[var(--ct-text,#17171a)] outline-none placeholder:text-[var(--ct-muted,#77777f)]" })}
        {!q && <kbd className="hidden" aria-hidden>Ctrl K</kbd>}
      </div>

      {open && !onPhone && <div className="sm-panel sm-drop sm-wide">{menu}</div>}
      {open && onPhone && createPortal(
        <div className="sm-sheet" role="dialog" aria-modal="true" aria-label="Search">
          <div className="sm-bar">
            <button type="button" aria-label="Close search" onClick={() => { setOpen(false); setQ(""); }}><Icon name="arrow-left" size={20} /></button>
            {field(sheetInput, { autoFocus: true })}
          </div>
          <div className="sm-panel">{menu}</div>
        </div>,
        document.querySelector(".ct") ?? document.body,
      )}
    </div>
  );
}
