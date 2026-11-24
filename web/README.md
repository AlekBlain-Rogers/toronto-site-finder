# Toronto Site Finder: Opportunity Map (front end)

Static site: Vite + React + TypeScript, MapLibre GL JS (CARTO Dark Matter basemap), Tailwind CSS, Zustand.
Data are the frozen backend exports in `public/data/` (built by `python src/export_web.py`; see
`public/data/DATA_CONTRACT.md`). The front end never changes them.

```
cd web
npm install
npm run dev          # http://localhost:5173/toronto-site-finder/  (also on your LAN: see the "Network" URL)
npm run build        # production build in web/dist
node scripts/serve-dist.mjs 4174   # serve dist like GitHub Pages (gzip): http://localhost:4174/toronto-site-finder/
```

Checks (each needs the dev server or serve-dist running; pass its URL as the last argument):
```
npm run screenshots -- phase3 [url]   # Playwright screenshots, phone / tablet / laptop -> ../outputs/figures/ui/
node scripts/share-test.mjs [url]     # build a view, Share, reopen the link in a new tab, compare
node scripts/a11y.mjs [url]           # axe-core on laptop + phone -> ../outputs/figures/ui/a11y_report.json
node scripts/keyboard-test.mjs [url]  # tab order, focus rings, Escape, dialog focus trap
node scripts/lighthouse.mjs [url]     # Lighthouse mobile + desktop (LH_GPU=1 to use the real GPU)
node scripts/og-image.mjs [url]       # regenerate the link-preview image and icons in public/
```

- **Base path:** `/toronto-site-finder/`, for GitHub Pages.
- **Deployment:** `.github/workflows/pages.yml` deploys `web/dist`. It is disabled (manual trigger only) while the repo is private.
