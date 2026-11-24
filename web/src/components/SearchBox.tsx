import { useEffect, useMemo, useRef, useState } from "react";
import Fuse from "fuse.js";
import { loadSearchIndex, type SearchRecord } from "../lib/loaders";
import { fmtPct } from "../lib/describe";
import { useApp } from "../store";

/** Address search (fuzzy, Fuse.js) as an accessible combobox. The index loads on first focus. */
export default function SearchBox({ autoFocus = false, onDone }: { autoFocus?: boolean; onDone?: () => void }) {
  const [index, setIndex] = useState<SearchRecord[] | null>(null);
  const [q, setQ] = useState("");
  const [active, setActive] = useState(-1);          // -1 = no option highlighted yet (Enter picks the top result)
  const [open, setOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const select = useApp((s) => s.select);
  const patchFilters = useApp((s) => s.patchFilters);

  const load = () => { if (!index) loadSearchIndex().then(setIndex).catch(() => setIndex([])); };
  useEffect(() => { if (autoFocus) { inputRef.current?.focus(); load(); } }, [autoFocus]); // eslint-disable-line

  const fuse = useMemo(() => index && new Fuse(index.map((r) => ({ ...r, idText: String(r.id) })), {
    keys: [{ name: "address", weight: 0.7 }, { name: "neighbourhood", weight: 0.2 }, { name: "idText", weight: 0.1 }],
    threshold: 0.35, ignoreLocation: true, minMatchCharLength: 2,
  }), [index]);
  const results = useMemo(() => (fuse && q.trim().length >= 2 ? fuse.search(q.trim(), { limit: 8 }).map((r) => r.item) : []), [fuse, q]);

  const choose = (r: SearchRecord) => {
    // make sure the site's layer is visible, then select it and fly there
    const f = useApp.getState().filters;
    if (r.file === "institutional_sites_2025" && !f.layers.institutional) patchFilters({ layers: { ...f.layers, institutional: true } });
    if (r.file === "zoning_unknown_sites_2025" && !f.layers.zoningUnknown) patchFilters({ layers: { ...f.layers, zoningUnknown: true } });
    select(r.id, { fly: true });
    setQ(""); setOpen(false);
    onDone?.();
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setOpen(true); setActive((a) => Math.min(a + 1, results.length - 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
    else if (e.key === "Enter" && results.length) { e.preventDefault(); choose(results[Math.max(active, 0)]); }
    else if (e.key === "Escape") { setOpen(false); setQ(""); onDone?.(); }
  };

  return (
    <div className="relative w-full">
      <label htmlFor="site-search" className="sr-only">Search an address</label>
      <input
        id="site-search" ref={inputRef} type="search" value={q} autoComplete="off" spellCheck={false}
        placeholder="Search an address or neighbourhood"
        role="combobox" aria-expanded={open && results.length > 0} aria-controls="site-search-list"
        aria-activedescendant={open && active >= 0 && results[active] ? `opt-${results[active].id}` : undefined}
        onFocus={() => { load(); setOpen(true); }}
        onBlur={() => window.setTimeout(() => setOpen(false), 150)}
        onChange={(e) => { setQ(e.target.value); setActive(-1); setOpen(true); }}
        onKeyDown={onKey}
        className="glass w-full rounded-xl pl-10 pr-3 py-2.5 text-sm text-slate-50 placeholder:text-slate-400 focus:outline focus:outline-2 focus:outline-glow-teal"
      />
      <svg aria-hidden viewBox="0 0 20 20" className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-300" fill="none" stroke="currentColor" strokeWidth="2">
        <circle cx="9" cy="9" r="6" /><path d="m14 14 4 4" />
      </svg>
      {open && q.trim().length >= 2 && (
        <ul id="site-search-list" role="listbox" className="glass absolute z-40 mt-2 w-full max-h-80 overflow-y-auto rounded-xl py-1 text-sm">
          {!index && <li className="px-3 py-2 text-slate-300">Loading addresses…</li>}
          {index && results.length === 0 && <li className="px-3 py-2 text-slate-300">No matching site in the ranked lists.</li>}
          {results.map((r, i) => (
            <li key={r.id} id={`opt-${r.id}`} role="option" aria-selected={i === active}
                onMouseDown={(e) => { e.preventDefault(); choose(r); }} onMouseEnter={() => setActive(i)}
                className={`cursor-pointer px-3 py-2 ${i === active ? "bg-white/10" : ""}`}>
              <div className="font-medium text-slate-50">{r.address ?? `Parcel ${r.id}`}</div>
              <div className="text-xs text-slate-300">
                {r.neighbourhood ?? "—"} · {r.tier} · {fmtPct(r.percentile)}{r.shortlist ? " · shortlist" : ""}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
