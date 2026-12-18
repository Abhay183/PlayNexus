/**
 * Nexus Premier League engine – public entry point (MIRRORED – see types.ts).
 */
export * from "./types";
/** Default (built-in fictional) data – only as the source of dataset v1; game logic takes a Roster. */
export { TEAMS, TEAM_IDS, PLAYERS, DEFAULT_ROSTER } from "./data";
export { indexRoster, playerOf, subRoster, type RosterIndex } from "./roster";
export {
  DEFAULT_DATASET_NAME, DEFAULT_LEAGUE, DEFAULT_AWARDS, DATASET_LIMITS, ROLES, HANDS, BOWL_TYPES, RATING_KEYS, defaultDataset, datasetRoster,
  validateDataset, coerceDataset, datasetCounts, surnameOf, slugify,
  type LeagueInfo, type CapAward, type DatasetAwards, type LeagueDataset, type DatasetIssue, type DatasetValidation,
} from "./dataset";
export {
  TEAM_COLUMNS, PLAYER_COLUMNS, LEAGUE_KEYS, csvCell, toCsv, unguardCell, parseCsv, datasetToCsv, csvTemplates, datasetFromCsv,
  type DatasetCsv, type CsvImportResult,
} from "./csv";
export { rngFromKey, matchRng, randomSeed, type Rng } from "./rng";
export {
  ENGINE_VERSION, SUPPORTED_ENGINE_VERSIONS, OVERS_OPTIONS, OVERS_PRESETS, MIN_OVERS, MAX_OVERS, LEGACY_DIFFICULTIES, DIFFICULTIES, DIFFICULTY_LABELS, validOvers,
  MAX_OVERSEAS, MIN_BOWLING_OPTIONS, XI_SIZE, MAX_SUPER_OVERS, SUPER_OVER_BATTERS, TIMING_CLAMP_MS,
  AI_RATING_DELTA, maxOversPerBowler, phaseOf, isSpin, isPace, canBowl, isBowlingOption, batScore, bowlScore, validateXI,
  suggestXI, feasibleXI, battingOrder, pickKeeper, eligibleBowlers, playerValue, pickLeaders, validateLeaders,
} from "./rules";
export {
  PITCHES, WEATHERS, PITCH_LABELS, WEATHER_LABELS, PITCH_NOTES, WEATHER_NOTES, isConditions, conditionsFor, dewActive, conditionEffect, conditionsLabel,
  type ConditionEffect,
} from "./conditions";
export {
  FIELD_PRESETS, FIELD_LABELS, FIELD_NOTES, PRESET_OUT, SPOT_XY, maxOutfielders, effectiveOut, fieldEffect, aiField, fieldPositions, type FieldEffect, type FieldSpot, type NamedFieldPreset,
  CUSTOM_SPOTS, CLOSE_SPOTS, MAX_DEEP, MAX_BEHIND_SQUARE_LEG, customEffect, fieldOut, isBehindSquareLeg, isDeepSpot, validateCustomField,
} from "./field";
export {
  LEGACY_SHOTS, SHOTS_V3, BOWL_LENGTHS, PACE_BANDS, VARIATIONS, SHOT_LABELS, FIXED_DIRECTION, BOWL_LENGTH_LABELS, PACE_BAND_LABELS, VARIATION_LABELS,
  SHOT_LENGTH_FIT, bowlChoices, validatePlan, planKind, legacyToPlan, shotFit,
  BAT_INTENTS, INTENT_LABELS, INTENT_NOTES, INTENT_SHOTS, autoShot, shotChoiceNote, type BatIntent,
} from "./model3";
export {
  FOOTWORKS, RUN_CALLS, FOOTWORK_LABELS, RUN_CALL_LABELS, footworkDelivery, shotFitV5, onStumps, deliveryEffectV5, dismissalKindV5, AI_V5, USER_V5,
} from "./model5";
export {
  REVIEWS_PER_INNINGS, REVIEWS_PER_SUPER_OVER, reviewsLeft, reviewsLeftIn, lbwTruth, caughtTruth, reviewResult, type Verdict,
} from "./review";
export {
  REGION_XY, DROP_BASE, BOUNDARY_SAVE, nearestFielder, placeFielders, applyFielding, spotRegion, type FielderSpot, type FieldingCtx, type FieldingIn, type FieldingOut,
} from "./fielding";
export {
  PACE_DELIVERIES, SPIN_DELIVERIES, INPUT_LINES, DELIVERY_LABELS, DIFFICULTY_TUNING, DIFFICULTY_TUNING_V1, DIFFICULTY_TUNING_V4, tuningFor, deliveryOptions, timingQuality, userAccuracy,
} from "./model";
export {
  createMatch, simulateMatch, replayMatch, applyAction, parseAction, parseBatInput, parseBowlInput, redactState, validateConfig,
  aggression, oversString, userBallCount, allBalls, isPlan, AI_AGGRESSION_DELTA, ballFielders, PUSH_ATTEMPT, PUSH_RISK,
} from "./match";
export {
  buildScorecard, inningsCard, matchMvpPoints, overSummary,
  type OverCard, type ReviewCount, type Scorecard, type InningsCard, type BattingLine, type BowlingLine, type FallOfWicket, type Partnership, type OverSummary, type FieldingLine,
} from "./scorecard";
export {
  STAGES, POINTS_WIN, POINTS_LOSS, DEFAULT_POINTS_RULE, validatePointsRule, type PointsRule, EMERGING_MAX_AGE, leagueGamesPerTeam, generateFixtures, netRunRate, computeTable, playoffStart, qualifier2, finalFixture,
  aggregateStats, leaders, computeAwards,
  type SeasonLength, type Stage, type Fixture, type ResultRecord, type TableRow, type PlayerSeasonStats, type AwardEntry, type SeasonAwards,
} from "./season";
export {
  FORMATS, SEEDINGS, RR_FINISHES, COMPETITION_LIMITS, GROUP_IDS, validateCompetitionOptions, sanitizeCompetitionName, teamStrength, seedTeams, nextPowerOfTwo, bracketOrder, knockoutSlots,
  assignGroups, buildCompetition, knockoutRoundName, resolveBracket, initialCompetitionFixtures, groupTables, competitionTable, groupKnockoutSlots, competitionBracket,
  progressCompetition, competitionStageLabel, competitionMatchCount, competitionFinish,
  type CompetitionFormat, type Seeding, type RoundRobinFinish, type CompetitionOptions, type CompetitionStructure, type BracketMatch, type BracketRound,
  type CompetitionFixture, type PlayedFixture, type CompetitionProgress,
} from "./competition";
