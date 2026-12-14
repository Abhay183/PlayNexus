/**
 * Games shown in the home page's featured showcase, in order: our most polished titles across
 * different genres. Edit this list to change the showcase. A slug that is missing or inactive is
 * skipped, and the slot is filled from games flagged "featured" in the admin.
 */
export const HOME_SHOWCASE = ["boundary-blitz", "chroma-clash", "nexus-chess", "word-forge", "spin-rally"] as const;

/** Never used to fill empty showcase slots: their artwork is too plain for the biggest spot on the page. */
export const SHOWCASE_EXCLUDE = new Set(["merge-2048", "tic-tac-toe-arena", "neon-serpent", "sudoku-zen", "mine-sweep"]);
