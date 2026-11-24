import { useEffect, useRef, useState } from "react";
import { DATA_URL } from "../lib/data";
import { useApp } from "../store";
import { CloseIcon } from "./Icons";

interface Summary {
  version: string;
  cv_2016_spatial: { pr_auc_mean: number; positive_rate: number };
  test_2021: { pr_auc: number; pr_auc_95ci: [number, number]; recall_top1pct: number; recall_top1pct_95ci: [number, number];
               roc_auc: number; pos_rate: number; baselines_pr_auc: Record<string, number> };
  tiers: Record<string, { hit_rate_2021: number; lift: number; share_of_2021_sites: number }>;
  investor_view: { shortlist_parcels: number };
}
const pct = (v: number, d = 1) => `${(v * 100).toFixed(d)}%`;

/** About the score, how it was tested, limitations, data date and credits (modal dialog). */
export default function AboutDialog() {
  const open = useApp((s) => s.aboutOpen);
  const setOpen = useApp((s) => s.setAboutOpen);
  const [sum, setSum] = useState<Summary | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    returnTo.current = document.activeElement as HTMLElement;
    if (!sum) fetch(`${DATA_URL}model_summary.json`).then((r) => r.json()).then(setSum).catch(() => {});
    panel.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
      if (e.key === "Tab" && panel.current) {              // keep focus inside the dialog
        const f = panel.current.querySelectorAll<HTMLElement>('a[href], button, [tabindex="0"]');
        const first = f[0], last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("keydown", onKey); returnTo.current?.focus?.(); };
  }, [open]); // eslint-disable-line
  if (!open) return null;
  const t = sum?.test_2021;

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/60 p-0 md:items-center md:p-6" onClick={() => setOpen(false)}>
      <div ref={panel} role="dialog" aria-modal="true" aria-labelledby="about-title" tabIndex={-1} onClick={(e) => e.stopPropagation()}
        className="glass max-h-[92vh] w-full overflow-y-auto rounded-t-3xl p-6 text-sm leading-relaxed text-slate-200 outline-none md:max-w-2xl md:rounded-3xl">
        <div className="flex items-start justify-between gap-4">
          <h2 id="about-title" className="text-xl font-semibold text-slate-50">About the Opportunity Map</h2>
          <button type="button" onClick={() => setOpen(false)} aria-label="Close About"
            className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-glow-teal">
            <CloseIcon className="h-5 w-5" />
          </button>
        </div>

        <Section title="What the score means">
          <p>Each property is <strong className="text-slate-50">ranked among about 469,000 Toronto parcels</strong> by a small neural network that
            learned where rezoning (OZ) and site-plan (SA) applications appeared. It was trained on what parcels looked like at the end of 2016 and
            which ones received an application in 2017–2021. A high rank means the parcel looks like places where development applications
            happened next. It is not a forecast of approval, profit or construction.</p>
          {sum && (
            <table className="mt-3 w-full text-xs">
              <caption className="mb-1 text-left text-slate-300">Back-test: share of each tier that received an application within 4 years (2022–2025)</caption>
              <thead><tr className="text-left text-slate-300"><th className="py-1 font-medium">Tier</th><th className="font-medium">Hit rate</th><th className="font-medium">vs. average parcel</th></tr></thead>
              <tbody>
                {Object.entries(sum.tiers).map(([k, v]) => (
                  <tr key={k} className="border-t border-white/10"><td className="py-1">{k}</td><td>{pct(v.hit_rate_2021, 2)}</td><td>{v.lift.toFixed(1)}×</td></tr>
                ))}
              </tbody>
            </table>
          )}
        </Section>

        <Section title="How it was tested">
          {t ? (
            <ul className="list-disc space-y-1 pl-5">
              <li>Frozen before testing, then evaluated <strong className="text-slate-50">once</strong> on a later period: parcels as of 2021, applications in 2022–2025.</li>
              <li>Precision–recall score (PR-AUC) <strong className="text-slate-50">{t.pr_auc.toFixed(3)}</strong> (95% CI {t.pr_auc_95ci[0].toFixed(3)}–{t.pr_auc_95ci[1].toFixed(3)}),
                about {Math.round(t.pr_auc / t.pos_rate)}× the {pct(t.pos_rate, 2)} base rate.</li>
              <li>The top 1% of parcels contained <strong className="text-slate-50">{pct(t.recall_top1pct)}</strong> of all sites that later received an application
                (95% CI {pct(t.recall_top1pct_95ci[0])}–{pct(t.recall_top1pct_95ci[1])}).</li>
              <li>Comparison: gradient boosting {t.baselines_pr_auc.gradient_boosting.toFixed(3)}, logistic regression {t.baselines_pr_auc.logistic_regression.toFixed(3)},
                simple rule {t.baselines_pr_auc.rule_of_thumb.toFixed(3)}. Validation used whole-neighbourhood blocks; random splits would have overstated accuracy by about 31%.</li>
            </ul>
          ) : <p className="text-slate-300">Loading results…</p>}
        </Section>

        <Section title="Key limitations">
          <ul className="list-disc space-y-1 pl-5">
            <li>Labels are <em>any</em> rezoning or site-plan application. About 17–22% are non-residential.</li>
            <li>Lot size and nearby activity drive the ranking. Assemblies of several small house lots are a known blind spot.</li>
            <li>Parcel boundaries and zoning are current, not historical. Building heights are mostly 2015 LiDAR; recent construction is flagged from permits.</li>
            <li>Lower-income, high-renter areas are flagged more often. The displacement flag marks parcels with registered rental buildings.</li>
            <li>Scores are ranks, not probabilities. Ownership, heritage detail and planning context are not verified.</li>
          </ul>
        </Section>

        <Section title="Data date">
          <p>Property features as of <strong className="text-slate-50">31 December 2025</strong>. Development applications, permits, the Development Pipeline and the rental
            registry were downloaded in November 2026. Model and outputs: {sum?.version ?? "v1.1-backend"}.</p>
        </Section>

        <Section title="Credits">
          <ul className="list-disc space-y-1 pl-5">
            <li>Contains information licensed under the <a className="underline" href="https://open.toronto.ca/open-data-license/" target="_blank" rel="noopener">Open Government Licence – Toronto</a> (City of Toronto Open Data).</li>
            <li>Contains information licensed under the TRCA Open Data Licence v1.0 (Toronto and Region Conservation Authority).</li>
            <li>GO Train stations: Open Government Licence – Ontario.</li>
            <li>Basemap © <a className="underline" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors © <a className="underline" href="https://carto.com/attributions" target="_blank" rel="noopener">CARTO</a>.</li>
          </ul>
          <p className="mt-3 text-xs text-slate-400">Model score, not investment advice. Ownership not verified.</p>
        </Section>
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return <section className="mt-5"><h3 className="mb-1.5 text-sm font-semibold uppercase tracking-wide text-slate-300">{title}</h3>{children}</section>;
}
