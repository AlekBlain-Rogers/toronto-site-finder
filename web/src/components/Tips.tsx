import { useState } from "react";

const KEY = "sf-tips-v1";
const STEPS = [
  { title: "Filter the map", body: "Start from a preset such as the buildable shortlist, or fine-tune tier, distance to transit, lot size and more." },
  { title: "Tap a site", body: "Open its card: why it ranks highly, key numbers, warnings, and links to Google Maps and Street View." },
  { title: "Share the view", body: "Every filter, site and camera angle lives in the link. Press Share to send exactly what you see." },
];
const seen = () => { try { return window.localStorage.getItem(KEY) === "done"; } catch { return false; } };
const remember = () => { try { window.localStorage.setItem(KEY, "done"); } catch { /* storage unavailable: show again next time */ } };

/** First-visit hints (3 short steps), dismissible, shown once. */
export default function Tips() {
  const [step, setStep] = useState(0);
  // shown straight away (not after the data loads): the filters work immediately, and on slow phones a card
  // that appears seconds later would also become the page's "largest paint"
  const [open, setOpen] = useState(() => !seen() && !new URLSearchParams(location.search).has("capture"));
  if (!open) return null;
  const close = () => { remember(); setOpen(false); };
  const s = STEPS[step];
  return (
    <div role="dialog" aria-labelledby="tips-title" aria-describedby="tips-body"
      className="glass absolute inset-x-3 top-20 z-50 mx-auto max-w-sm rounded-2xl p-4 text-sm md:top-auto md:bottom-6 md:left-auto md:right-6 md:mx-0">
      <p className="text-xs font-semibold uppercase tracking-wide text-glow-teal">Tip {step + 1} of {STEPS.length}</p>
      <h2 id="tips-title" className="mt-1 text-base font-semibold text-slate-50">{s.title}</h2>
      <p id="tips-body" className="mt-1 text-slate-200">{s.body}</p>
      <div className="mt-3 flex items-center justify-between">
        <button type="button" onClick={close} className="rounded-lg px-2 py-1 text-slate-300 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-glow-teal">Skip</button>
        <div className="flex items-center gap-1.5" aria-hidden>
          {STEPS.map((_, i) => <span key={i} className={`h-1.5 w-1.5 rounded-full ${i === step ? "bg-glow-teal" : "bg-white/25"}`} />)}
        </div>
        <button type="button" autoFocus onClick={() => (step < STEPS.length - 1 ? setStep(step + 1) : close())}
          className="rounded-lg bg-white/90 px-3 py-1.5 font-semibold text-night-950 hover:bg-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-glow-teal">
          {step < STEPS.length - 1 ? "Next" : "Got it"}
        </button>
      </div>
    </div>
  );
}
