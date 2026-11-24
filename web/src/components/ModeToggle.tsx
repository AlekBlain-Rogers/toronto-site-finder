import { useApp } from "../store";

/** Segmented 2D / 3D switch (radio-group semantics for keyboard and screen readers). */
export default function ModeToggle() {
  const mode = useApp((s) => s.mode);
  const setMode = useApp((s) => s.setMode);
  const opt = (m: "2d" | "3d", label: string) => (
    <button
      type="button"
      role="radio"
      aria-checked={mode === m}
      onClick={() => setMode(m)}
      className={`px-3 py-1.5 text-sm font-semibold rounded-lg transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-glow-teal ${
        mode === m ? "bg-white/90 text-night-950" : "text-slate-200 hover:bg-white/10"
      }`}
    >
      {label}
    </button>
  );
  return (
    <div role="radiogroup" aria-label="Map view" className="glass flex gap-1 p-1 rounded-xl">
      {opt("2d", "2D")}
      {opt("3d", "3D")}
    </div>
  );
}
