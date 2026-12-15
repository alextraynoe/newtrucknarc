# Day Score model (12/10/2026)

Refit: download the three master tabs (`m<gid>.csv`) and Open-Meteo archive weather (`wx.json`) into a `data/` folder next to
these scripts, run `python3 -I explore2.py` (builds `days.pkl`), then `python3 -I export.py`, and copy the resulting
`day_score_model.json` to `TruckNarcAI/Data/`. Edit the hard-coded scratch path at the top of `fit.py` / `export.py` first.

Target: log(trucks that day), 318 weekday filming days with 5+ trucks and 1h+ span, controlling for log(hours) and year.
Held-out (month-blocked CV) skill over hours+year: 0.13. Temperature carries it (alone 0.14): cold days and very hot days beat
mild ones. Rain days -3%/-13% (own data / citywide DEP tickets within month). Weekday, wind, holidays: no measurable effect.
Score = percentile of the weather/season/calendar term among all days 2022-26, stretched so ~10 days a year reach 100.
