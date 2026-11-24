# Toronto Site Finder: Opportunity Map (front end)

Static site: Vite + React + TypeScript, MapLibre GL JS (CARTO Dark Matter basemap), Tailwind CSS, Zustand.
Data are the frozen backend exports in `public/data/` (built by `python src/export_web.py`; see
`public/data/DATA_CONTRACT.md`). The front end never changes them.

```
cd web
npm install
npm run dev          # http://localhost:5173/toronto-site-finder/  (also on your LAN: see the "Network" URL)
npm run build        # production build in web/dist
npm run screenshots -- phase2   # Playwright screenshots (phone / tablet / laptop) -> outputs/figures/ui/
node scripts/share-test.mjs     # end-to-end test: build a view, Share, reopen the link in a new tab, compare
```

- **Base path:** `/toronto-site-finder/`, for GitHub Pages.
- **Deployment:** `.github/workflows/pages.yml` deploys `web/dist`. It is disabled (manual trigger only) while the repo is private.
