# Plate patterns — research for Alex to OK (updated 12/21/2026, after an exhaustive search)

## Bottom line
There is **no official DMV document that lists plate layouts**. But two official-grade sources pin NY down completely, and NJ is covered by an official advisory:

### New York — CONFIRMED (official data)
- **NYC Dept. of Finance parking-ticket data (NYC Open Data nc67-uf89)**, 5,000-plate samples by registration class: **COM (commercial) = `99999AA` 99%**, **TRC (tractor) = `99999AA` 99%**, PAS (passenger) = `AAA9999` 98%, OMT (taxi/for-hire) = `A999999A` 77% (e.g. Y123456C) + `9A99A` 19% (e.g. 1A23B — medallions).
- **NY DMV (personalized-plate rules)** says `12345AB` and `ABC1234` are *reserved by DMV* serial patterns — i.e. they are only issued in series, never vanity. Consistent with the data above.
- **NY DMV class codes**: COM = commercial incl. full-size vans and most pickups; TRC = regular tractor; OMT = taxi/TLC/stand-by; OMR/OML = omnibus/livery. (Class codes, not layouts.)
- => A NY plate shaped `99999AA` IS a commercial (COM/TRC) plate. In your data: 4,496 of 4,589 NY filings (98%). The few other NY shapes are vanity/special plates.

### New Jersey — official advisory + format
- **NJ MVC Advisory 2010-005**: series beginning **X** are commercial, T = trailer, some S = school; some passenger plates also begin S/T/X but say "Garden State" at the bottom. NJ MVC commercial page: Code 11 trucks/tractors say "COMMERCIAL".
- **Format** (Wikipedia, not official): current commercial serial `X BC-D12` (e.g. XPV-U29), since mid-2012. In your data: `AAAA99` = 1,238 of 1,565 NJ filings (79%), all examples X-prefixed. The other 21% are passenger-style NJ shapes (`A99AAA`, `AA999A`) — vans/pickups registered as passenger, which NJ allows.
- NYC's ticket data labels EVERY out-of-state plate "PAS", so it can't tell us anything for NJ/other states.

### Other states — NOT confirmable from official sources
Your shapes (filings): IN `9999999` 174 of 176; PA `AAA9999` 73 / `AA99999` 34; AZ `AA99999` 94 of 97; CT `A999999` 44 / `AA99999` 18; TX `A999999` 56; IL `A9999999` 47.
- IN: BMV/administrative code say truck plates carry the weight class; no official format found (hobby sources: older truck series = 6 digits + letter).
- PA: PennDOT says truck plates are labelled "TRUCK"; plates starting with Y are old trucks; hobby sites only.
- CT: commercial plates since 8/2015 are an "omni" format with a stacked COMM (collector site; digit count disputed).
- TX: TxDMV spec: truck plates use the same ABC-1234 / 123-ABCD sequencing as passenger.
- IL: B-truck plates are for ≤8,000 lb trucks; ISP doc example `12345A` (5 digits + letter).
- MA: commercial normal series prefix "CON" (Wikipedia).
- AZ: ADOT issues plates in random sequence; no commercial-specific format.
=> For these, only the observed shapes from YOUR data are available; they're consistent within each state (the table above) but not officially documented.

## Proposed rules (please OK / change)
1. Plates always ALL CAPS, letters and digits only (**already done in the app**).
2. **State suggestion from shape** (never overwrites what you typed): `99999AA` → NY; `XAA-A99` i.e. 4 letters starting with X + 2 digits → NJ; 7 digits → IN (your data; ask if unsure).
3. **Commercial check**: NY `99999AA` (COM/TRC) and NJ X-prefix = confirmed commercial. A NY plate shaped `AAA9999` (passenger) on a truck → flag "passenger plate — check". Never block.
4. **Ambiguous characters**: in NY `99999AA`, positions 1–5 are digits and 6–7 letters, so read 0/O, 1/I, 5/S, 8/B accordingly; same for NJ `XAAA99`.
5. Vanity/special plates (FIBEROPS…) are valid; never reject.
