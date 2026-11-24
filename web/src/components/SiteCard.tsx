import { useEffect, useRef } from "react";
import {
  constructionText, describeSite, fmtArea, fmtDist, fmtPct, googleMapsUrl, hitRateSentence, priorText, siteTitle, storeys, streetViewUrl,
} from "../lib/describe";
import { LAND_TYPE_SHORT } from "../lib/filters";
import { shareView } from "../lib/share";
import { useApp } from "../store";

const TIER_STYLE: Record<string, string> = {
  "Top 1%": "bg-[#ff9be0] text-night-950",
  "1-5%": "bg-[#b072ff] text-night-950",
};

/** Details for the selected site (side panel on laptops, bottom sheet on phones / tablets). */
export default function SiteCard() {
  const selected = useApp((s) => s.selected);
  const rec = useApp((s) => (s.selected != null ? s.sites.get(s.selected) : undefined));
  const quadrantOf = useApp((s) => s.quadrantOf);
  const nbLoaded = useApp((s) => s.neighbourhoods.size);
  const select = useApp((s) => s.select);
  const status = useApp((s) => s.status);
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => { if (rec) headingRef.current?.focus({ preventScroll: true }); }, [rec?.props.id]); // eslint-disable-line
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && useApp.getState().selected != null) select(null); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [select]);

  if (selected == null) return null;
  if (!rec) return <p className="text-sm text-slate-300">{status === "ready" ? "Loading this site…" : "Loading…"}</p>;

  const p = rec.props;
  const [lon, lat] = rec.center;
  const quadrant = nbLoaded ? quadrantOf(p.neighbourhood) : undefined;
  const reasons = [p.reason_1, p.reason_2, p.reason_3].filter(Boolean) as string[];
  const unknownZone = p.land_type === "zoning_unknown" || p.land_type === "residential_unknown_zone";

  return (
    <article aria-labelledby="site-title" className="space-y-4 text-sm text-slate-200">
      <header className="flex items-start justify-between gap-3">
        <div>
          <h2 id="site-title" ref={headingRef} tabIndex={-1} className="text-lg font-semibold leading-snug text-slate-50 outline-none">{siteTitle(p)}</h2>
          <p className="text-slate-300">{p.neighbourhood ?? "Neighbourhood unknown"}{quadrant ? ` · ${quadrant}` : ""}</p>
        </div>
        <button type="button" onClick={() => select(null)} aria-label="Close site details"
          className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-glow-teal">
          <svg viewBox="0 0 20 20" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><path d="M5 5l10 10M15 5 5 15" /></svg>
        </button>
      </header>

      <div className="flex flex-wrap items-center gap-2">
        <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${TIER_STYLE[p.tier] ?? "bg-slate-300 text-night-950"}`}>{p.tier}</span>
        <span className="text-slate-100">{fmtPct(p.percentile)} of Toronto properties</span>
        {p.shortlist && <span className="rounded-full border border-glow-teal/60 px-2.5 py-0.5 text-xs text-glow-teal">Buildable shortlist #{p.shortlist_rank}</span>}
      </div>

      {/* Flags first: they change how everything below should be read */}
      <div className="space-y-2">
        {p.displacement_flag && (
          <div role="note" className="rounded-xl border border-warn-400/70 bg-warn-400/15 p-3 text-warn-300">
            <strong className="block text-[13px] text-warn-300">Displacement risk</strong>
            <span className="text-slate-100">A registered rental apartment building stands on this parcel
              {p.rental_units ? ` (${p.rental_units.toLocaleString()} rental units)` : ""}. Redevelopment would affect current tenants;
              rental replacement rules apply.</span>
          </div>
        )}
        {p.recent_construction && (
          <Flag tone="info" title="Recently built or under construction">{constructionText(p)}: building permits since 2016 show new construction here.</Flag>
        )}
        {unknownZone && <Flag tone="info" title="Zoning unknown, verify">Outside Zoning By-law 569-2013; check zoning and ownership before any assessment.</Flag>}
        {p.prior_ozsa_2016_2022 && <Flag tone="muted" title="Prior application">{`An OZ/SA application was submitted here in ${priorText(p)}.`}</Flag>}
      </div>

      <p className="leading-relaxed text-slate-100">{describeSite(p, quadrant)}</p>

      {reasons.length > 0 && (
        <section aria-label="Why the model ranks it highly">
          <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-300">Why it ranks highly</h3>
          <ul className="flex flex-wrap gap-1.5">
            {reasons.map((r) => <li key={r} className="rounded-full border border-glow-violet/50 bg-glow-violet/10 px-2.5 py-1 text-xs text-slate-50">{r}</li>)}
          </ul>
        </section>
      )}

      <dl className="grid grid-cols-2 gap-2">
        <Stat k="Lot area" v={fmtArea(p.lot_area_m2)} />
        <Stat k="Built FAR" v={p.built_far.toFixed(2)} />
        <Stat k="Unused height" v={p.unused_height_m == null ? "Not mapped" : p.unused_height_m >= 0
          ? `${Math.round(p.unused_height_m)} m (≈${storeys(p.unused_height_m)} storeys)` : `${Math.round(p.unused_height_m)} m (over limit)`} />
        <Stat k="Nearest station" v={`${fmtDist(p.dist_station_m)}${p.station_status === "open" ? "" : " (future)"}`} />
        <Stat k="Prior applications" v={priorText(p)} />
        <Stat k="Construction" v={constructionText(p)} />
        <Stat k="Land type" v={LAND_TYPE_SHORT[p.land_type] ?? p.land_type} />
        <Stat k="Soft site" v={p.soft_site ? "Yes (≥ 4 storeys)" : p.soft_site_3 ? "Only ≥ 3 storeys" : "No"} />
      </dl>

      <p className="rounded-xl bg-white/5 p-3 text-xs leading-relaxed text-slate-200">{hitRateSentence(p)}</p>

      <div className="grid grid-cols-3 gap-2">
        <button type="button" onClick={() => shareView(siteTitle(p))} className="btn">Share</button>
        <a className="btn" href={googleMapsUrl(lat, lon)} target="_blank" rel="noopener">Google Maps</a>
        <a className="btn" href={streetViewUrl(lat, lon)} target="_blank" rel="noopener">Street View</a>
      </div>

      <p className="text-[11px] text-slate-400">Model score, not investment advice. Ownership not verified.</p>
    </article>
  );
}

function Stat({ k, v }: { k: string; v: string }) {
  return (
    <div className="rounded-xl border border-white/10 bg-white/5 px-3 py-2">
      <dt className="text-[11px] text-slate-300">{k}</dt>
      <dd className="text-[13px] font-medium text-slate-50">{v}</dd>
    </div>
  );
}

function Flag({ tone, title, children }: { tone: "info" | "muted"; title: string; children: React.ReactNode }) {
  return (
    <div role="note" className={`rounded-xl border p-3 ${tone === "info" ? "border-sky-300/50 bg-sky-300/10" : "border-white/15 bg-white/5"}`}>
      <strong className="block text-[13px] text-slate-50">{title}</strong>
      <span className="text-slate-200">{children}</span>
    </div>
  );
}
