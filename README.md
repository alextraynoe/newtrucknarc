# TRUCKNARC

Single-file dashboard (`index.html`, no build step) for tracking NYC Citizens Air Complaint Program filings.

## Run it

```bash
npm run serve        # then open http://localhost:8765 (not the file directly: file:// forces slow proxy fallbacks)
```

## Test it

```bash
npm install          # jsdom
npm test             # regenerates tests/app.js from index.html, then runs all sixteen suites; every line must say PASSED
```

## Layout

- `index.html` — the whole app. Lazy-loads `data/map/*` (Map tab), `data/day_score_model.json` + assets/mascot (Home card), `company_scores.json` / `company_crosswalk.json` (Company Tiers).
- `data/forecast.json`, `data/history/` — nightly earnings model output (`.github/workflows/forecast.yml`, code in `model/`).
- `portal-data` branch — `portal.json`, the NYC ticket-portal status snapshot (`.github/workflows/portal.yml`, `tools/portal_snapshot.js`).
- `portal-proxy.gs` — Google Apps Script that gives Really Good Refresh a live portal check (deploy notes in its header).
- `data/map/` — heat map, 1-minute school/park blocks, places, top blocks (built by `tools/heat_*`, `tools/streets/`).
- `tools/` — offline builders (company scores, crosswalk, day-score fit, bulk OATH download). `tools/cache/` is local only.
- `tests/` — Node suites (pure-function vm tests + jsdom page tests with fixtures).
