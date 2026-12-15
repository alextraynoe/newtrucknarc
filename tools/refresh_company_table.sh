#!/bin/sh
# Rebuilds the whole company table from fresh data (weekly in CI: .github/workflows/company.yml; or by hand).
#   1. bulk OATH download (DEP idling, 2022+)        ~3 min    → tools/cache/oath_dep_idling_2022-01-01.csv
#   2. NYC side of the table                         ~4 s      → data/company_nyc.json  (Company Tiers tab) + per-respondent totals
#   3. your companies: refresh sheets, look up only NEW names (NYS corp / FMCSA / other tickets), refresh idling records offline
#                                                              → data/company_lookups.jsonl
#   4. scores (1-10, expected $ per filed complaint)           → company_scores.json
set -e
cd "$(dirname "$0")/.."
[ "$1" = "--skip-download" ] || node tools/download_oath.js 2022-01-01
node tools/company_nyc.js
node tools/lookup_companies.js --refresh-sheets
node tools/build_scores.js
