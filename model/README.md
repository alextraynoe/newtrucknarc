# TRUCKNARC payout forecast

Predicts the cash you will actually receive from every complaint and summons you already have,
stage by stage, with timing, ranges, and backtests.

## Refresh
```
pip install pandas numpy scipy scikit-learn openpyxl matplotlib requests gspread google-auth
python3 tn_fetch.py --sheet-creds service_account.json   # or: --csv-dir <folder of exported tabs>  (pulls ALL ~370k citywide idling cases)
TN_NOW=$(date +%F) python3 tn_backtest.py                 # ~10 min; refreshes backtest + calibration data
TN_NOW=$(date +%F) python3 tn_forecast.py                 # forecast -> ../work/forecast.pkl
python3 tn_report.py                                      # workbook -> ../out/TRUCKNARC_payout_forecast.xlsx
python3 tn_ablation.py                                    # optional: lens ablations
```
For `--sheet-creds`, share the sheet with a Google service account's email.
Without one, download each tab as CSV and pass `--csv-dir`.

## Files
- `tn_data.py`: loads tabs and citywide data, builds one row per item, and reconstructs each item's stage as of any date (no leakage).
- `tn_model.py`: stage models (summons, dismissal, default), payment cure models (current-status, unpaid = censored), DEP queue, and the Monte Carlo.
- `tn_backtest.py`: cutoffs 2024-07 to 2026-06. Compares the stage model, a direct dollar model (gradient boosting) and a naive baseline. Also writes Brier scores and calibration.
- `tn_ablation.py`: drops one lens at a time and tests on holdout.
- `tn_forecast.py` / `tn_report.py`: final forecast and workbook.

## Key assumptions (also in the workbook's Assumptions tab)
- DEP pays 25% × min(amount the respondent actually paid, penalty). This was checked against all 927 Paid rows.
- Self-pursue: 50% of the penalty (default = max) if the respondent pays. This is **your assumption; confirm it**.
- NOV issue date ≈ first hearing − 60 days. DEP wait = recent lag plus drift. Year-less request dates are read as 2025.

## Changes made when this was wired into the dashboard (12/2/2026)
- tn_fetch.py also pulls AE9x idling tickets under "MISCELLANEOUS AGENCIES" (where citizen complaints land from ~2025). Without them the run could not see recent issuance lags.
- tn_data.orig_hearing forces nanosecond dates; under pandas 3 every unpaid default was valued at $0. Versions are pinned in requirements.txt.
- tn_insights.py produces the citywide backlog table the export expects; tn_publish.py sanity-checks and writes data/.
- Reproduction check: $549,800 here vs $549,090 in the original 12/2 export.
