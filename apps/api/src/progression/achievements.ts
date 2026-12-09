/** Achievement catalogue. Seeded into the DB; unlock rules live in ProgressionService. */
export const ACHIEVEMENTS = [
  { code: "FIRST_GAME", name: "First Steps", description: "Finish your first game.", icon: "footprints", xpReward: 25 },
  { code: "FIRST_WIN", name: "First Victory", description: "Win a game for the first time.", icon: "trophy", xpReward: 50 },
  { code: "EXPLORER", name: "Explorer", description: "Play 5 different games.", icon: "compass", xpReward: 75 },
  { code: "GAMES_25", name: "Regular", description: "Finish 25 games.", icon: "gamepad-2", xpReward: 100 },
  { code: "GAMES_100", name: "Dedicated", description: "Finish 100 games.", icon: "flame", xpReward: 250 },
  { code: "DAILY_PLAYER", name: "Daily Player", description: "Play on 3 consecutive days.", icon: "calendar-check", xpReward: 75 },
  { code: "STREAK_7", name: "Unstoppable", description: "Play on 7 consecutive days.", icon: "zap", xpReward: 200 },
  { code: "SPEED_MASTER", name: "Speed Master", description: "Finish 10 racing games.", icon: "gauge", xpReward: 100 },
  { code: "RACING_CHAMPION", name: "Racing Champion", description: "Hold the #1 all-time score on a racing game.", icon: "flag", xpReward: 250 },
  { code: "PUZZLE_EXPERT", name: "Puzzle Expert", description: "Win 10 puzzle, logic or brain games.", icon: "puzzle", xpReward: 150 },
  { code: "CHALLENGER", name: "Challenger", description: "Complete a daily challenge.", icon: "target", xpReward: 50 },
  { code: "MULTIPLAYER_DEBUT", name: "Worthy Opponent", description: "Finish your first multiplayer match.", icon: "swords", xpReward: 50 },
  { code: "MULTIPLAYER_LEGEND", name: "Multiplayer Legend", description: "Win 10 multiplayer matches.", icon: "crown", xpReward: 300 },
  { code: "TOURNAMENT_CHAMPION", name: "Tournament Champion", description: "Win a tournament.", icon: "medal", xpReward: 500 },
  { code: "LEVEL_10", name: "Rising Legend", description: "Reach level 10.", icon: "star", xpReward: 150 },
] as const;

export type AchievementCode = (typeof ACHIEVEMENTS)[number]["code"];
