import { currentUrl, writeUrlNow } from "./urlSync";
import { useApp } from "../store";

/** Share the current view: native share sheet on touch devices, otherwise copy the link and show a toast. */
export async function shareView(title: string) {
  writeUrlNow();
  const url = currentUrl();
  const touch = window.matchMedia("(pointer: coarse)").matches;
  if (touch && typeof navigator.share === "function") {
    try { await navigator.share({ title, text: "Toronto Site Finder", url }); return; } catch { /* cancelled -> fall back */ }
  }
  try {
    await navigator.clipboard.writeText(url);
  } catch {
    // http on a LAN address has no Clipboard API: fall back to a temporary textarea
    const ta = document.createElement("textarea");
    ta.value = url; ta.style.position = "fixed"; ta.style.opacity = "0";
    document.body.appendChild(ta); ta.select();
    document.execCommand("copy");
    ta.remove();
  }
  useApp.getState().showToast("Link copied to clipboard");
}
