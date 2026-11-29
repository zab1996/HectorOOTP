# Changelog — Hector 3.0 Web

What changed since **Hector 2.4.5 Beta** (Python/Tkinter desktop), through the move to a browser app and ideas drawn from **PortalOOTP**.

## Unreleased — league / normalisation math

- **Percentiles:** real 0 values (0.00 HR/9, 0.0 WAR, 0 ZR) are ranked instead of dropped; missing = blank/“-”. Production-stat pools need a minimum sample (batters PA ≥ 100 or G ≥ 30, SP IP ≥ 40, RP IP ≥ 15; `PERCENTILE_QUALIFIERS`) and pitcher stats rank SP vs SP / RP vs RP.
- **Neutral park:** factors now apply at half weight (`raw / (0.5·PF + 0.5)`); SLG/OPS/wOBA use PF HR/PF blend, AVG/OBP use PF AVG, ISO = adjSLG − adjAVG. Trade Total is no longer park-scaled (`parkTradeTotalMultiplier` returns 1.0; legacy behind `PARK_TRADE_TOTAL_SCALING`).
- **Archetypes:** descending curves clamp to the first knot (17–18-year-olds no longer zeroed for Youth/Prospect); production rates regress toward league average by PA/IP; batter K% now reads SO% (Batter).
- **Teams / League:** slot model (top 9 batters, 5 SP, 7 RP; PA/IP-weighted) instead of unweighted all-roster sums; POS “P” included; League uses explicit majors only; YoY regresses W% toward .500 (k = 70); removed league_trend; super teams work with <10 clubs.
- **Radar:** ARS = mean of top-3 pitches; DEF position-weighted.
- **Parse:** `ipToDecimal` (45.2 = 45⅔) and `veloMidpoint` helpers.

## Acknowledgments

Thanks to **PortalOOTP** and **quarterback** for the inspiration for the improvement ideas.

## Platform rewrite

| Before (2.4.5) | After (Hector 3.0 Web) |
|----------------|-------------------------|
| Desktop Tkinter GUI | Static web pages in the browser |
| Python scoring engines | JavaScript in `static/js/hector/` |
| Local file load into the desktop app | Upload HTML in the browser |
| In-app / file-based session | **IndexedDB** (players) + **localStorage** (settings) |
| Desktop packaging | `npx serve`, Docker/nginx, or any static host |

No server-side math: all scoring and tools run client-side. Legacy FastAPI / `hector_core` / Jinja scaffolding was removed from this tree so the project is static-only.

## Carried forward from Hector 2.4.5

Core product still includes the 2.4.5 spine:

- **Pitchers / Batters** — weighted ratings scoring (2.4.5 used editable weight files; web **Options** UI is listed under New)
- **Teams** — organization aggregates
- **Trade** — two-sided trades (including draft-pick lineage)
- **Contract** — comps → suggested AAV / years
- **StatsPlus** profile links via `{pid}` URL template
- Live filters, search, and row highlights (UX evolved for the web)

## From Portal (ported or adapted)

Features inspired by PortalOOTP, reimplemented for the browser app:

| Area | In Hector 3.0 Web |
|------|-------------------|
| Stats scoring | Stats-based **Total** + sample floors (IP/G); toggle with ratings Total on Pitchers/Batters |
| League tools | **League Analysis** (parity, parks, talent WAR, YoY); **Team List** for parks/standings |
| Discovery | **Percentiles**, **player cards**, **Archetypes** (franchise philosophies + Fit %) |
| Hidden Gems | Categories such as AAAA, Miscast, Toolsy (further evolved below) |
| Contracts / market | Richer MISC columns (YL, CV/TY, ECV/ETY); role-pooled **$/WAR**; **Neutral park** on Trade & Compare |

## New in Hector 3.0 Web

Not in 2.4.5; beyond or distinct from Portal where noted:

- **Draft** tab + optional **Draft Class.html** pool (dedicated tab vs a draft *mode* on roster lists)
- **Compare** page with ratings **radar**
- **Upload** checklist, multi-file UX, and export screenshot guide — including an **import field check** that reports required / recommended columns present or missing on Player List (and related) HTML before you rely on scoring
- **Options weights UI** — in-app editor for ratings and pitcher/batter **stats weights** (not a Portal feature; 2.4.5 edited weight files on disk)
- **Customizable weights without reload** — save in Options and Totals refresh via client-side rescore; no app restart or re-upload
- **Upcoming FA** — signed players in their final year with no extension (different market signal than Portal’s Extension Watch)
- **Team Salary** — PuckPedia-style multi-year payroll grid and pie charts
- **Glossary** — score definitions with TOC / per-page jumps
- **Hidden Gems** extras (page marked **under construction**): amended AAAA (minors matched by position group to productive majors), Starter Converts / Reliever Converts, Park Nerfed (majors only), **Gem%**
- Web polish such as column filters (e.g. durability “Iron Man” / “Ironman” normalize)

## Unreleased — valuation, trade & contract math

- **Trade:** draft picks now live on the normalised 0–100 scale (R1P1 = 65 pts; was 65% of the raw max score). Position-importance factor is continuous across rounds 10→11 (0.5 → 0.1). Contract Δ WAR→points conversion fixed (points per WAR = 100 ÷ best WAR of that type). New **replacement-level adjustment** toggle (default on; `max(0, norm − repl)^1.35`, repl = p25 of MLB-rostered) with raw and adjusted totals both shown.
- **$/WAR:** `vs_pool` no longer null for low-WAR players (overpaid 0.2-WAR players go negative); pool medians use a true median for even n.
- **Surplus PV:** new multi-year discounted surplus (`hector/surplus.js`) — regressed projected WAR, aging curve, arb escalator, extension years; shown per player and side total on Trade, and for current / suggested deals on Contract. Discount rate configurable (default 8%).
- **Contract:** suggested length uses total term (TY with CV) when present, YL fallback; $/WAR is aggregate Σsalary/ΣWAR; true median for even n.
- **Hidden Gems:** AAAA keeps everything ≥ comp p25 (≥ p75 flagged stronger) with age-vs-level and scout-accuracy-shrunk POT headroom in Gem%; Toolsy age cap 27 → 24.
- **Team Salary:** arbitration years project ×1.4/yr; `YL` of `-` with a salary still counts the current year.

## Unreleased — core scoring (math/core)

- **Pitcher role value (ratings)** — Total × role factor (SP 1.0, RP/CL 0.88; SPs with STM < 40 get up to −15% extra); pitcher penalties now multiplied by a configurable Penalty scale (default 10) so they are no longer no-ops. Pitcher core weights (Stuff/Movement/Control) unchanged. Options → Pitcher weights → Role.
- **Batter positional value (ratings)** — runs-scale positional adjustment (C +12 … DH −17) × Points per run (**default 0 = off**; Calibrate reports r(Total, WAR) at 0/0.05/0.1/0.15 so you can test it in your league), with partial credit for strong secondary-position ratings. 1B range/arm defaults unchanged (0.2); optional TDP weights for 2B/SS (default 0).
- **Potential model** — POT − current gap scaled by age (full ≤19, none ≥27) and scout accuracy (Very High 1.0 … Very Low 0.35), batters and pitchers, Draft included. Options → Potential model.
- **Stats mode sample size** — wRC+/OPS+/ERA+/FIP- are now regressed to league average (baseline) by `n/(n+k)` instead of shrunk toward 0. `sample_reliability.regression: 0` restores the old behavior.
- **Calibrate to my league** (opt-in, batters only) — OLS of wRC+ on batter ratings; review proposed vs current weights, then Apply. Also shows r(Total, WAR) for MLB batters at several positional Points-per-run values.
- Saved weight trees from older versions are filled with the new defaults automatically (no value migrations).
