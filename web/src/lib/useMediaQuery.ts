import { useEffect, useState } from "react";

/** True while the media query matches (re-renders on change). */
export function useMediaQuery(q: string): boolean {
  const [on, setOn] = useState(() => window.matchMedia(q).matches);
  useEffect(() => {
    const m = window.matchMedia(q);
    const h = () => setOn(m.matches);
    m.addEventListener("change", h);
    return () => m.removeEventListener("change", h);
  }, [q]);
  return on;
}

export const useWide = () => useMediaQuery("(min-width: 1024px)");
