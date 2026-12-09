# IPL 2026 league dataset (DRAFT builder)

`pnpm --filter api dataset:ipl` (`--refresh` re-downloads sources, `--no-save` skips the DB) builds a league
dataset of the real IPL 2026 teams and players, validates it with the shared engine validator
(`src/league/engine/dataset.ts`, imported read-only) and saves it **as a DRAFT only** named
"Indian Premier League 2026 (draft – needs legal clearance)" via `LeagueDatasetService` (import → update, both
audit-logged as the seeded admin). Re-running updates the same draft. It never publishes and never touches any
other dataset row (checked before/after; the built-in and hand-made datasets are on a protected-id list).

**Legal:** team names are trademarks and player names carry personality rights. Publishing is a decision for
Emizentech management/legal, not for this script. No logos, photos or artwork are used.

## Sources and licences

| Source | Licence | Used for | Stored at |
|---|---|---|---|
| Cricsheet IPL ball-by-ball (Hist* tables, imported by `import:cricsheet`) | ODC-By 1.0 | teams, squads, grounds, cities, roles, ratings, team "style" lines, spin/pace inference | `data/cricsheet/<sha>/` |
| Cricsheet people register `people.csv` | ODC-By 1.0 | Cricsheet id → ESPNcricinfo id(s) | `data/cricsheet/register/<sha>/` |
| Wikidata SPARQL (query.wikidata.org), exact match on ESPNcricinfo id P2697 | CC0 | name (English label), date of birth P569, country for sport P1532 / citizenship P27, playing hand P741, position P413 | raw responses `data/ipl-dataset/wikidata/batch-*.json` (+ `.rq` query) |
| Cricsheet T20I + ODI archives (`t20s_csv2.zip`, `odis_csv2.zip`; only `*_info.csv` read) | ODC-By 1.0 | nationality cross-check / fallback (latest men's international team) | `data/cricsheet/intl/<sha>/` |

Attribution required on any public use: "Contains data from Cricsheet (cricsheet.org), ODC-By 1.0" and Wikidata (CC0, attribution courteous).
One request per file, generic User-Agent `PlayNexus-dataset-builder/1.0 (dev)`, cached; Wikidata in batches of 120 ids.
ESPNcricinfo / Cricbuzz / iplt20.com pages are never fetched.

## Field mapping

* **Teams** – the 10 team names of IPL 2026 exactly as in Cricsheet; `id` = slug of the name (cut at a word boundary to the
  24-char limit: `royal-challengers`); `ground`/`city` = most-played 2026 venue (ties alphabetical). Venue names over the
  60-char limit drop the ", City" suffix (and the "Bharat Ratna Shri" honorific) – flagged. `short` and `colors` are
  PlayNexus entries (common abbreviation; approximate kit colours, not brand assets) – flagged unverified. `motto` is empty
  (no invented slogans). `style` = the computed 2026 team metric in which the team ranks best (8 metrics: run rate,
  powerplay/death run rate, sixes, economy, powerplay/death economy, wickets per innings).
* **Squads** – every player with ≥1 IPL 2026 appearance; a player who appeared for two teams goes to the one with more
  appearances (latest match on a tie). 2025 carry-over is only used if a squad is below 15 (not needed for 2026).
* **name** – Wikidata English label when the match is unique and the label is 3–40 chars without brackets; otherwise
  Cricsheet's name. **short** – surname; names shared league-wide get initials, then full first names.
* **role** (IPL 2024–26, per match appeared): WK if any stumping in 2023–26 or Wikidata position "wicket-keeper", and
  < 3 balls bowled per match; AR if (≥ 9 balls bowled and ≥ 6 balls faced per match) or (≥ 5 bowled and ≥ 10 faced);
  BOWL if ≥ 9 bowled; else BAT.
* **bowl** – `none` for WKs and for BATs with < 12 balls bowled in 2023–26. Otherwise Wikidata P413 if it names a
  bowling style; otherwise an **inference** from phase usage over ≥ 60 legal balls (2023–26): powerplay share ≤ 30 % and
  middle-overs share ≥ 60 % → spin, written as generic `off` (finger/wrist and direction are not knowable from open
  data); middle share < 60 % and (powerplay ≥ 35 % or death ≥ 25 %) → pace, written as `medium`; anything else → `medium`
  fallback. Every inferred/fallback value is flagged.
* **bat** – Wikidata P741; otherwise `R` (flagged). **arm** – `L` only for orthodox/wrist; otherwise `R` (flagged).
* **nation** – Wikidata P1532 (country for sport); else P27 (citizenship) unless the player's latest men's international
  team in Cricsheet disagrees (then the international team, flagged); else the Cricsheet international team; else `IND`
  (flagged). Caribbean countries map to `WI`, UK/England/Wales to `ENG`. **overseas** = nation ≠ IND.
* **age** – from Wikidata date of birth, as of 2026-12-08; missing → league median (flagged).

## Ratings (1–100)

Window IPL 2023–2026 (super overs excluded), season weights 2026 ×1, 2025 ×0.6, 2024 ×0.35, 2023 ×0.2.
Each rate is shrunk toward the mean of the player's role (data-derived prior) with pseudo-counts:

* batting average `(runs + 4·prior)/(outs + 4)`, balls per dismissal likewise; strike rate and boundary % with 120 balls;
* bowling wickets per ball, economy and dot % with 300 balls; fielding events per match with 8 matches.

Scores (z-scores across the 202 players; bowling across players who bowl):

* **tech** = 0.5·z(average) + 0.5·z(balls per dismissal)
* **power** = 0.6·z(strike rate) + 0.4·z(boundary %)
* **skill** = z(log wickets per ball) (bowling strike rate is its reciprocal, so one term covers both)
* **control** = 0.6·z(−economy) + 0.4·z(dot %)
* **field** = per-match catches + run-outs (+ stumpings for keepers), keepers and others ranked separately

Scale: each score's percentile is mapped onto the **built-in dataset's** distribution of the same rating (skill/control:
players who bowl; field: keepers vs others), so the engine's tuning still applies; non-bowlers get skill/control 0.
Then a calibration shift of **+4 batting / −4 bowling** (`IPL_BAT_SHIFT`, `IPL_BOWL_SHIFT`) is applied because real IPL
XIs field more specialist bowlers than the built-in teams. With it, 200 AI-vs-AI 20-over matches (NORMAL) give a median
innings score in the 155–180 target band (see `report.json → calibration`). Ordering always comes from the real stats.

## Outputs (`data/ipl-dataset/`, gitignored)

`ipl-2026-draft.json` (dataset), `provenance.csv` (every field: value, source, note, unverified flag), `unverified.csv`
(review list), `report.json` (validation, team summary, source shares, rating distribution, top-10 lists, calibration).
