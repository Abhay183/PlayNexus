# IPL 2026 league dataset (DRAFT builder)

`pnpm --filter api dataset:ipl` (`--refresh` re-downloads / re-queries every source, `--no-save` skips the DB) builds a
league dataset of the real IPL 2026 teams and full squads, validates it with the shared engine validator
(`src/league/engine/dataset.ts`, imported read-only) and saves it **as a DRAFT only** named "Indian Premier League 2026"
via `LeagueDatasetService` (import → update, both audit-logged as the seeded admin). Re-running updates the same draft
(recognised by name + creator + the notes marker). It never publishes and checks that every other dataset row
(built-in, hand-made, the published one and the earlier v5 IPL draft) is unchanged.

**Legal:** team names are trademarks and player names carry personality rights. The site admin stated on 2026-12-09 that
Emizentech holds legal clearance (recorded in the dataset notes); publishing remains the admin's decision in /admin/league.
No logos, crests, photos, sponsor marks or artwork are used – colours are plain hex values.

## Sources and licences

| Source | Licence | Used for | Cached at (gitignored) |
|---|---|---|---|
| Cricsheet IPL ball-by-ball (Hist* tables, `import:cricsheet`) | ODC-By 1.0 | team names, 2026 appearances, grounds, cities, roles, ratings, team "style" lines, spin/pace inference | `data/cricsheet/<sha>/` |
| Cricsheet people register `people.csv` | ODC-By 1.0 | Cricsheet id ↔ ESPNcricinfo id(s); unique-name links | `data/cricsheet/register/<sha>/` |
| Cricsheet men's T20 csv2 archives: T20I, Syed Mushtaq Ali Trophy, BBL, PSL, SA20, CPL, ILT20, T20 Blast; ODI info files | ODC-By 1.0 | ratings/roles for squad players without IPL 2023–26 data; nationality cross-check | `data/cricsheet/intl/<sha>/` |
| Wikidata SPARQL (query.wikidata.org) | CC0 | English label, date of birth P569, country for sport P1532 / citizenship P27, playing hand P741, position P413, ESPNcricinfo id P2697; team short name P1813, home venue P115, colour P462/P465 | `data/ipl-dataset/wikidata/*.json` (+ `.rq`) |
| English Wikipedia via the MediaWiki Action API (`action=query&prop=revisions|pageprops`) | CC BY-SA 4.0 | "2026 &lt;team&gt; season" squad tables (full squads, nationality, birth date, batting/bowling style, Overseas/withdrawn notes), player infoboxes (batting, bowling, birth_date, country, role), franchise infobox colours, team navbox colours, team codes from the "2026 Indian Premier League" points table | `data/ipl-dataset/wikipedia/*.json`; every revision used: `wikipedia-revisions.csv` |

Requests: generic User-Agent `PlayNexus-dataset-builder/1.0 (dev)` (no personal data), one request per Cricsheet file,
Wikidata in batches of 120 ids (1.5 s apart), Wikipedia in batches of 50 titles (1.2 s apart, `maxlag=5`, retry with
back-off on 429/5xx). All raw responses are cached, so re-runs are reproducible and offline. ESPNcricinfo, iplt20.com,
Cricbuzz, Howstat, Kaggle and unofficial APIs are never fetched (ESPNcricinfo *ids* are only read from Cricsheet,
Wikidata and Wikipedia text). Wikitext is parsed as text only (`scripts/lib/ipl-wiki.ts`, unit-tested in
`test/ipl-wiki.test.ts`); nothing from it is evaluated.

### Attribution that must be shown where the data is displayed

* "Contains data from Cricsheet (https://cricsheet.org), made available under the Open Data Commons Attribution License 1.0."
* "Includes facts from Wikipedia (https://en.wikipedia.org), CC BY-SA 4.0 – article revisions listed in wikipedia-revisions.csv", and "Data from Wikidata (CC0)".
* The league tagline carries a short form ("Data: Cricsheet (ODC-By 1.0), Wikidata (CC0), Wikipedia (CC BY-SA 4.0)…").

## Squads

* Teams = the 10 IPL 2026 teams exactly as named by Cricsheet.
* Members = the team's squad table in the English Wikipedia article "2026 &lt;team&gt; season" (latest revision, recorded).
  Rows marked withdrawn (dagger / "Withdrawn" note) are kept only if the team still has room under the validator's
  25-player maximum (a game-design limit that equals the IPL's own squad cap) and the player appeared in 2026, in order of
  2026 appearances; every left-out player is listed in `report.json → excluded`.
* Linking a row to Cricsheet (for stats), in order: (1) article → Wikidata item → ESPNcricinfo id (P2697) → register;
  (2) ESPNcricinfo id cited in the article → register; (3) exact normalised name equality with a Cricsheet player who
  appeared for the same team in 2026; (4) Cricsheet "initials + surname" ("SU Parakh" ↔ "Sahil Parakh") among the team's
  still-unlinked rows and players, unique in both directions; (5) the only person in the whole register with exactly that
  name, not playing for another team in 2026. Links (4)–(5) are flagged for review. A row whose link points to a
  non-biography page (e.g. "List of … cricketers") is treated as "no article".
* Cricsheet 2026 players not on any list are added (flagged) if their team has room, else reported.

## Field priorities (first available wins; lower sources are recorded as cross-checks)

| Field | Priority |
|---|---|
| name | squad-table name (commonly used name) → Wikidata label → Cricsheet |
| bat | Wikidata P741 → infobox `batting` → squad table |
| bowl | `none` if the player doesn't bowl in the data (WK, or BAT with < 12 balls in 2023–26). Else Wikidata P413 → infobox `bowling` → squad table; no written style → v5 phase-usage inference (flagged). fast / fast-medium → `fast`; medium-fast / medium → `medium`; off break → `off`; leg break / googly → `leg`; slow left-arm orthodox → `orthodox`; left-arm wrist / unorthodox → `wrist` |
| arm | infobox → squad table ("Left-arm" / "Right-arm"); orthodox/wrist imply L |
| nation | Wikidata P1532 → P27 (unless the Cricsheet international team disagrees) → Cricsheet men's T20I/ODI team → infobox `country` → squad table; disagreements flagged |
| overseas | squad-table "Overseas" note (the IPL designation); flagged if it contradicts the nation |
| date of birth / age | Wikidata P569 → infobox `birth_date` → squad table; a date implying age outside 15–50 is ignored; age as of 2026-12-08; none → league median (flagged) |
| role | keeper signal (stumpings, Wikidata position, infobox role) + < 3 balls bowled/match → WK; else IPL 2024–26 usage, else men's T20 usage (≥ 3 matches): AR if (≥ 9 bowled & ≥ 6 faced per match) or (≥ 5 & ≥ 10), BOWL if ≥ 9 bowled, else BAT; else Wikidata position / infobox role; else AR if a bowling style is listed, BAT if not (flagged) |
| team short | Wikidata P1813 → points-table code in "2026 Indian Premier League" |
| team colours | Wikidata P462/P465 → infobox `{{color box}}` → navbox background → colour names in the infobox → navbox text / group colours; CSS colour names converted to their exact CSS hex; shades closer than 80 (RGB distance) to a chosen colour skipped; < 3 colours → neutral #FFFFFF / #111111 (flagged) |
| ground | most-played 2026 venue (Cricsheet); names over 60 chars drop the ", City" suffix; still too long → Wikidata P115 label whose words all occur in the Cricsheet name |

When the top source is contradicted by two lower sources that agree with each other (typically a year-only or
mistyped Wikidata date vs. infobox + squad table), the agreeing value is used and flagged.

## Ratings (1–100) – unchanged method from v5, plus non-IPL evidence

Window 2023–2026, weights 2026 ×1, 2025 ×0.6, 2024 ×0.35, 2023 ×0.2 (super overs excluded). Evidence: IPL (Hist tables)
when the player has any IPL match in the window; else men's T20 matches from the Cricsheet archives above, with all counts
× 0.5 (weaker evidence → stronger shrinkage); else none. Each rate is shrunk toward the role mean of IPL players
(pseudo-counts: 4 dismissals; 120 balls faced; 300 balls bowled; 8 matches for fielding).

* **tech** = 0.5·z(average) + 0.5·z(balls per dismissal); **power** = 0.6·z(strike rate) + 0.4·z(boundary %)
* **skill** = z(log wickets per ball); **control** = 0.6·z(−economy) + 0.4·z(dot %)
* **field** = catches + run-outs (+ stumpings for keepers) per match, keepers and others ranked separately

z-scores and percentiles are taken over players with evidence; each percentile is mapped onto the built-in dataset's
distribution of the same rating, then **+4 batting / −4 bowling** (`IPL_BAT_SHIFT`, `IPL_BOWL_SHIFT`). Players without
any evidence get **conservative priors** = the 25th percentile of that rating among players with data of the same role
(all players when the role itself is a fallback) – flagged. 200 AI-vs-AI 20-over matches (NORMAL) check that the
median innings stays in the 155–180 band (`report.json → calibration`).

## Outputs (`data/ipl-dataset/`, gitignored)

`ipl-2026.json` (dataset), `provenance.csv` (every field: value, source, note incl. article URL + revision id,
unverified flag), `unverified.csv` (review list), `wikipedia-revisions.csv` (title, revision id, timestamp, URL of every
Wikipedia page used), `report.json` (validation, squads, exclusions, link issues, per-field source shares, rating
distribution, top-10 lists, calibration).
