/**
 * Structured "how to play" guides, keyed by game slug. Rewritten from each game's own meta.json
 * (instructions + controls) into goal / steps / scoring / controls so the game page and the in-game
 * help can lay them out properly. Nothing here adds rules that the game itself doesn't implement.
 *
 * Keep in step with src/games/<module>/meta.json when a game's rules or keys change. A game without an
 * entry falls back to the plain instructions paragraph and controls list from the database.
 *
 * Controls: `keys` is a list of alternatives (each item is one key, or a combination written "Shift + Space");
 * `pointer` is plain text for mouse and touch. Either may be omitted when a game has no such control.
 */
export interface GuideControl { action: string; keys?: string[]; pointer?: string }
export interface GameGuide {
  goal: string;
  steps: string[];
  scoring: string[];
  /** Advice the game's own instructions already give. */
  notes?: string[];
  controls: GuideControl[];
}

const PAUSE: GuideControl = { action: "Pause", keys: ["Esc", "P"], pointer: "Pause button in the top bar" };
const ARROWS = ["←", "→", "↑", "↓"];
const WASD = ["W", "A", "S", "D"];

export const GAME_GUIDES: Record<string, GameGuide> = {
  "hoop-shot": {
    goal: "Score as many baskets as you can in 60 seconds.",
    steps: [
      "Drag back from anywhere on the court and release to shoot.",
      "The further you pull, the harder the shot. The dotted arc previews the start of the flight.",
      "Keep scoring in a row to build your multiplier before the buzzer.",
    ],
    scoring: [
      "Basket: 100 points. Swish (no rim or board): 150.",
      "Every 3 baskets in a row raises the multiplier, up to ×4. A miss resets it.",
      "A ball still in the air when the buzzer sounds still counts.",
    ],
    controls: [
      { action: "Aim and shoot", pointer: "Drag back and release" },
      { action: "Shot angle", keys: ["↑", "↓"] },
      { action: "Shot power", keys: ["←", "→"] },
      { action: "Shoot", keys: ["Space", "Enter"] },
      PAUSE,
    ],
  },
  "brick-blitz": {
    goal: "Clear every brick without losing all three lives.",
    steps: [
      "Launch the ball and keep it in play with the paddle.",
      "Where the ball hits the paddle controls the angle it leaves at.",
      "Catch falling capsules: green widens the paddle for 12 seconds, amber adds two extra balls.",
      "You lose a life when every ball in play has fallen.",
    ],
    scoring: [
      "Brick: 10 points. Armoured bricks take two hits: 5 for the first, 20 when destroyed.",
      "Clearing a level: bonus of 100 × level, up to 500.",
    ],
    controls: [
      { action: "Move paddle", keys: ["←", "→", "A", "D"], pointer: "Move the pointer or drag across the screen" },
      { action: "Launch ball", keys: ["Space", "↑"], pointer: "Tap" },
      PAUSE,
    ],
  },
  "nexus-chess": {
    goal: "Checkmate the computer, or a real opponent online.",
    steps: [
      "You play White in your first game; colours alternate each time you play again.",
      "Pick a piece to see its legal moves, then choose a highlighted square or drag the piece there.",
      "When a pawn promotes, choose the new piece from the pop-up.",
      "There is no undo, so check each move before you drop the piece.",
      "To play a person, open the Multiplayer lobby. Online games give each move a 2-minute clock and alternate colours on every rematch.",
    ],
    scoring: [
      "Win: 1000, plus up to 400 for winning in fewer moves.",
      "Multiplied by difficulty: Easy ×0.75, Medium ×1, Hard ×1.35.",
      "Draw: 300. Loss: 10 per point of material you captured, up to 150.",
    ],
    controls: [
      { action: "Select and move a piece", keys: ["Enter", "Space"], pointer: "Click or tap, or drag and drop" },
      { action: "Move the cursor", keys: [...ARROWS, ...WASD] },
      { action: "Cancel selection", keys: ["Backspace", "X"] },
      { action: "Promote to", keys: ["Q", "R", "B", "N"], pointer: "Pick from the pop-up" },
      PAUSE,
    ],
  },
  "chroma-clash": {
    goal: "Get rid of all your cards before the CPU players do.",
    steps: [
      "Before your first move, choose 1–3 CPU opponents and whether stacking is on.",
      "Match the top card of the discard pile by colour, number or symbol.",
      "Wilds go on anything and let you pick the next colour. A Wild +4 is only allowed when you hold no card of the current colour.",
      "Can't or don't want to play? Draw one card. You may play it straight away if it fits, or keep it.",
      "When you play your second-to-last card, call \"Last card!\" (before or right after playing). If a CPU catches you first, you draw 2.",
    ],
    scoring: [
      "Go out first and you score the cards left in the CPU hands: numbers at face value, Skip, Reverse and +2 at 20, wilds at 50.",
      "If a CPU goes out first, you score 0.",
    ],
    notes: [
      "Skip makes the next player miss a turn. Reverse changes direction; with two players it works like Skip.",
      "+2 and Wild +4 make the next player draw and lose their turn. With stacking on, they can answer with another to pass the total on.",
      "You can catch a CPU that forgets to call \"Last card!\" too.",
    ],
    controls: [
      { action: "Play a card", keys: ["←", "→", "Enter"], pointer: "Click or tap the card" },
      { action: "Draw, or keep the drawn card", keys: ["D"], pointer: "Tap the draw pile" },
      { action: "Call \"Last card!\"", keys: ["L"] },
      { action: "Catch a CPU that forgot", keys: ["C"] },
      { action: "Choose a wild colour", keys: ["1–4"], pointer: "Tap the colour" },
      PAUSE,
    ],
  },
  "cipher-crack": {
    goal: "Crack all three vault codes, each within 10 attempts.",
    steps: [
      "Fill the active row with symbols and submit it.",
      "EXACT counts symbols that are right and in the right slot. PARTIAL counts symbols that are in the code but in a different slot.",
      "The counts are totals: they don't tell you which slots they refer to. Use them to narrow down the code.",
      "A vault you fail to crack reveals its code and scores nothing.",
    ],
    scoring: [
      "Per vault: (attempts left + 1) × 100 × difficulty (1 / 1.5 / 2).",
      "Time bonus of up to 200, fading over 3 minutes.",
    ],
    notes: [
      "Easy: 4 slots, 6 symbols, no repeats, plus a counter of codes that still fit every clue.",
      "Normal: 4 slots, 6 symbols, repeats allowed. Hard: 5 slots, 8 symbols, repeats allowed.",
    ],
    controls: [
      { action: "Place a symbol", keys: ["1–6"], pointer: "Tap a symbol key (1–8 on Hard)" },
      { action: "Clear a slot", pointer: "Tap a filled slot in the active row" },
      { action: "Clear the last symbol", keys: ["Backspace"], pointer: "CLEAR button" },
      { action: "Submit guess", keys: ["Enter"], pointer: "SUBMIT, once the row is full" },
      { action: "Next vault", keys: ["Enter", "Space"], pointer: "Tap after the door opens" },
      PAUSE,
    ],
  },
  "four-in-a-row": {
    goal: "Connect four of your discs in a line before the CPU or your online opponent does.",
    steps: [
      "Choose a column to drop your disc into its lowest free slot.",
      "Lines count horizontally, vertically or diagonally.",
      "Block your opponent's lines before they complete them.",
      "If the grid fills with no line, the game is a draw.",
      "Against the CPU the match is first to 2 games (at most 5), and the starting player alternates each game.",
    ],
    scoring: [
      "Vs CPU, game won: 200 + 10 for each of your 21 discs you didn't need. Draw: 60. Match won: +300.",
      "Vs CPU, all points are multiplied by the level: Easy ×0.6, Medium ×1, Hard ×1.5.",
      "Online: win, lose or draw against a real opponent.",
    ],
    notes: ["Online you have 30 seconds per move. Running out of time forfeits the match."],
    controls: [
      { action: "Drop a disc", keys: ["1–7"], pointer: "Click or tap a column" },
      { action: "Move, then drop (vs CPU)", keys: ["←", "→", "A", "D", "Space", "Enter", "↓"] },
      PAUSE,
    ],
  },
  "boundary-blitz": {
    goal: "Chase down the target in 3 overs (18 balls) before losing 3 wickets.",
    steps: [
      "Before the ball arrives, pick a direction and choose ground or lofted.",
      "Swing as the ball reaches you. Early timing drags it to the leg side, late timing pushes it to the off side.",
      "Big misses can get you bowled.",
      "Targets: Easy 30, Normal 36, Hard 40.",
    ],
    scoring: [
      "10 points per run.",
      "Win bonus: 150 + 25 per ball to spare, capped at 550.",
    ],
    notes: [
      "Lofted shots can clear the rope for six but can be caught. Ground shots are safer, but fielders can cut them off.",
      "Wides add 1 run and are bowled again.",
    ],
    controls: [
      { action: "Swing", keys: ["Space", "Enter"], pointer: "Click or tap" },
      { action: "Leg side, straight, off side", keys: ["←", "→", "A", "D"], pointer: "Tap the left, middle or right of the screen" },
      { action: "Lofted or along the ground", keys: ["↑", "↓", "W", "S"], pointer: "Upper half lofted, lower half ground" },
      PAUSE,
    ],
  },
  "wicket-hunter": {
    goal: "Defend the total: take wickets and keep the batter from reaching the target.",
    steps: [
      "Choose a delivery: Pace, Swing, Spin, Yorker or Bouncer. Choose the same type again to flip the swing or spin direction.",
      "Set your mark on the pitch. The shaded bands show yorker, full, good, back-of-a-length and short.",
      "Start the run-up and release when the sweeping needle is in the green zone for a perfect delivery.",
      "Early releases go fuller, late ones drag short.",
    ],
    scoring: [
      "Wicket: 150. Dot ball: 20.",
      "Defend the total: 400, plus 10 per run left in the target (up to 40), plus 20 per ball left if you bowl them out.",
    ],
    notes: [
      "Aim at the stumps on a good length and keep changing it up.",
      "A ball too wide or over head height is a wide: +1 run and bowled again.",
    ],
    controls: [
      { action: "Choose delivery", keys: ["1–5"], pointer: "Tap a delivery button" },
      { action: "Move the pitch mark", keys: [...ARROWS, ...WASD], pointer: "Drag on the pitch" },
      { action: "Start run-up", keys: ["Space", "Enter"], pointer: "Tap BOWL" },
      { action: "Release the ball", keys: ["Space", "Enter"], pointer: "Tap anywhere, in the green" },
      PAUSE,
    ],
  },
  "cricket-duel": {
    goal: "Outscore the CPU or a real opponent in a two-innings duel of guesses.",
    steps: [
      "When batting, pick a shot: 1, 2, 3, 4 or 6.",
      "When bowling, pick the shot you think the batter will play. A correct read takes a wicket.",
      "Picks stay hidden until both sides lock in.",
      "Each innings lasts 12 balls or 3 wickets. The second innings ends as soon as the target is passed.",
      "Against the CPU a coin toss decides who bats first.",
    ],
    scoring: [
      "The higher total wins. Equal scores are a tie.",
      "Vs CPU, your points: every run you score, 15 per wicket you take, +150 for a win or +50 for a tie.",
    ],
    notes: ["On Medium and Hard the CPU bowler starts reading your favourite shots.", "Online you have 20 seconds per ball."],
    controls: [{ action: "Pick a shot or a read", keys: ["1", "2", "3", "4", "6"], pointer: "Click or tap" }, PAUSE],
  },
  "neon-dash": {
    goal: "Run as far as you can without hitting anything.",
    steps: [
      "Jump over blocks and spikes. You can jump a second time in mid-air.",
      "Duck under the amber barriers that hang from above. They can't be jumped.",
      "Hold down in mid-air to fall faster.",
      "Hitting any obstacle ends the run.",
    ],
    scoring: ["Distance earns points continuously.", "Each cyan orb: 5 points."],
    controls: [
      { action: "Jump, double jump", keys: ["Space", "↑", "W"], pointer: "Tap the upper part of the screen" },
      { action: "Duck, fast fall", keys: ["↓", "S"], pointer: "Hold the bottom third of the screen" },
      PAUSE,
    ],
  },
  "fruit-slash": {
    goal: "Slice fruit, avoid bombs and don't let three fruits fall.",
    steps: [
      "Swipe across fruit to slice it.",
      "Slice three or more in one swipe for a combo.",
      "Never slice a bomb: it ends the run.",
      "Each fruit that falls back down unsliced is a miss. Three misses end the run.",
    ],
    scoring: ["Fruit: 10 points.", "Combo of 3 or more: 10 extra points per fruit in the combo."],
    controls: [
      { action: "Slice", keys: ["Space"], pointer: "Hold the mouse button and drag, or swipe" },
      { action: "Move the blade", keys: ARROWS },
      PAUSE,
    ],
  },
  "highway-rush": {
    goal: "Weave through traffic for as long as you can.",
    steps: [
      "Steer left and right to avoid other cars.",
      "Your speed rises over time.",
      "Any collision ends the run.",
    ],
    scoring: [
      "Points for distance travelled.",
      "Near miss (passing very close): 25 points.",
      "Chain near misses within about 2.5 seconds to build a streak, up to ×5 on the bonus.",
    ],
    controls: [
      { action: "Steer", keys: ["←", "→", "A", "D"], pointer: "Press and drag toward where you want to drive" },
      PAUSE,
    ],
  },
  "math-sprint": {
    goal: "Reach the target score before the 60 seconds run out.",
    steps: [
      "Type the answer to each problem. It's accepted the moment it matches; submit early if you like.",
      "A wrong answer costs 1 second, resets your combo and shows the correct answer.",
      "Problems step up from level 1 to 3 during the run.",
      "Targets: Easy 700, Normal 550, Hard 350.",
    ],
    scoring: [
      "Correct answer: 10 points × the problem's level (1 to 3).",
      "Combo bonus: +2 for each consecutive correct answer, up to +20.",
    ],
    notes: [
      "Easy: adding and taking away within 20, times tables to 5.",
      "Normal: within 100, times tables to 12 and exact division.",
      "Hard: bigger numbers, squares up to 20, percentages and two-step problems.",
    ],
    controls: [
      { action: "Type the answer", keys: ["0–9"], pointer: "On-screen keypad" },
      { action: "Delete a digit", keys: ["Backspace"], pointer: "Keypad back key" },
      { action: "Submit", keys: ["Enter"], pointer: "Check key" },
      PAUSE,
    ],
  },
  "memory-match": {
    goal: "Find every matching pair in as few moves as you can.",
    steps: [
      "Flip two cards per move.",
      "If the symbols match, the pair stays face up.",
      "If not, both flip back after a moment, or as soon as you flip another card.",
      "Clear every pair to win.",
    ],
    scoring: [
      "Pair: 100 points.",
      "Final bonus: 50 for each move under 2.5× the number of pairs, plus 10 for each second under 6 seconds per pair.",
    ],
    controls: [
      { action: "Flip a card", keys: ["Space", "Enter"], pointer: "Click or tap the card" },
      { action: "Move the cursor", keys: ARROWS },
      PAUSE,
    ],
  },
  "merge-2048": {
    goal: "Merge tiles until you make 2048, then keep going.",
    steps: [
      "Every move slides all tiles up, down, left or right.",
      "Two tiles with the same number merge into one worth double.",
      "A new 2 or 4 appears after every move, so keep space free.",
      "Reaching 2048 wins the run. You can carry on until no move is possible.",
    ],
    scoring: ["Every merge adds the new tile's value to your score."],
    controls: [
      { action: "Slide tiles", keys: [...ARROWS, ...WASD], pointer: "Swipe on the board" },
      PAUSE,
    ],
  },
  "mine-sweep": {
    goal: "Reveal every safe square without hitting a mine.",
    steps: [
      "Numbers show how many of the 8 neighbouring squares hide a mine.",
      "Flag squares you think are mines.",
      "Choosing a number whose flags already match it reveals its remaining neighbours.",
      "Hitting a mine ends the run.",
    ],
    scoring: [
      "Clear the board: 100 per mine, plus 20 for each second under par.",
      "Hit a mine: 1 point per safe square you revealed.",
    ],
    controls: [
      { action: "Reveal a square", keys: ["Space", "Enter"], pointer: "Left click or tap" },
      { action: "Place or remove a flag", keys: ["F"], pointer: "Right click, or long-press (0.4 s)" },
      { action: "Open around a number", pointer: "Click or tap a revealed number" },
      { action: "Move the cursor", keys: ARROWS },
      PAUSE,
    ],
  },
  "putt-paradise": {
    goal: "Finish the course at or under par (28).",
    steps: [
      "Drag back from the ball and release to putt. The further you pull, the harder the putt; the dotted guide shows the line.",
      "Fast balls lip out of the cup, so finish gently.",
      "Sand slows the ball. Slopes push it along the arrows.",
      "Water costs a 1-stroke penalty and replays from your last spot. At par + 4 strokes the ball is picked up.",
    ],
    scoring: [
      "Per hole: 100, plus 40 for each stroke under par (minus 40 for each over, never below 0).",
      "Hole-in-one: 200 extra.",
    ],
    controls: [
      { action: "Aim and putt", pointer: "Drag back from the ball and release" },
      { action: "Rotate the aim", keys: ["←", "→"] },
      { action: "Fine aim", keys: ["↑", "↓"] },
      { action: "Charge and putt", keys: ["Space"], pointer: "Hold, then release" },
      { action: "Skip the hole intro", keys: ["Space"], pointer: "Tap" },
      PAUSE,
    ],
  },
  "pixel-logic": {
    goal: "Solve three picture puzzles from the number clues.",
    steps: [
      "The clues beside each row and above each column list the runs of filled cells in that line, in order.",
      "Fill cells you are sure about. Mark cells you know are blank with ✕.",
      "A clue dims when its line is complete.",
      "A wrong fill shows in red and counts as a mistake.",
    ],
    scoring: [
      "Per puzzle: a base of 200 / 500 / 1000, plus a time bonus that shrinks the longer you take.",
      "Minus 50 per mistake.",
    ],
    notes: ["On Easy a mistake only costs points. On Normal and Hard you have 3 lives per puzzle, and losing them all ends the run."],
    controls: [
      { action: "Fill a cell", keys: ["Space", "Enter"], pointer: "Left click or tap (Fill mode)" },
      { action: "Mark a blank (✕)", keys: ["X"], pointer: "Right click, or tap in Mark mode" },
      { action: "Paint a line", keys: ["Hold Space or X while moving"], pointer: "Click and drag along a row or column" },
      { action: "Move the cursor", keys: ARROWS },
      { action: "Switch Fill / Mark", keys: ["M"], pointer: "Fill / Mark buttons" },
      { action: "Undo", keys: ["Z", "Ctrl + Z", "Backspace"], pointer: "Undo button" },
      PAUSE,
    ],
  },
  "pattern-mind": {
    goal: "Get at least 9 of 12 puzzles right.",
    steps: [
      "Number sequence: choose the number that comes next.",
      "Shape matrix: every row follows the same rule (turning, dots, colours, sizes or shapes). Choose the tile that completes the grid.",
      "Odd one out: choose the item that breaks the rule the others share.",
      "After each answer, read the rule, then continue.",
    ],
    scoring: [
      "Correct answer: 100 × difficulty (Easy 1, Normal 2, Hard 3), plus a speed bonus of up to 100.",
      "Streak multiplier: ×1.25 at 3 in a row, ×1.5 at 5, ×2 at 8 or more.",
    ],
    notes: ["Time per round: 30 s on Easy, 25 s on Normal, 20 s on Hard."],
    controls: [
      { action: "Choose an answer", keys: ["1–6", "A–F"], pointer: "Click or tap an option" },
      { action: "Move between options", keys: [...ARROWS, "Enter"] },
      { action: "Next round", keys: ["Enter", "Space"], pointer: "Next button" },
      PAUSE,
    ],
  },
  "penalty-duel": {
    goal: "Win a penalty shootout against the CPU or a real opponent.",
    steps: [
      "As the striker, pick the zone you aim for. As the keeper, pick the zone you dive to.",
      "Zones are as seen from the penalty spot.",
      "Same zone and it's saved; otherwise it's a goal.",
      "Roles swap every kick: five kicks each, then sudden death in pairs.",
    ],
    scoring: [
      "More goals after the kicks wins. The shootout stops early once one side can't catch up.",
      "Vs CPU, your points: 100 per goal you score, 150 per save, +400 for winning the shootout.",
    ],
    notes: ["On Medium and Hard the CPU learns which zones you favour.", "Online you have 15 seconds per kick."],
    controls: [{ action: "Aim or dive", keys: ["←", "↓", "→", "1", "2", "3"], pointer: "Click or tap a zone" }, PAUSE],
  },
  "penalty-kings": {
    goal: "Win the shootout by scoring more and saving more.",
    steps: [
      "Your kick: lock the moving aim marker, then set the power.",
      "Too much power (the red zone) can send the ball over the bar. Soft shots give the keeper more time.",
      "Shots near the posts are harder to save.",
      "Your save: choose where to dive before the ball arrives. Diving too early lets clever strikers switch sides.",
    ],
    scoring: ["Goal or save: 100 points.", "Winning the shootout: 500."],
    controls: [
      { action: "Lock aim, then set power", keys: ["Space", "Enter"], pointer: "Click or tap" },
      { action: "Dive (keeper)", keys: ["←", "→"], pointer: "Tap the spot in the goal" },
      { action: "Dive high or low", keys: ["Hold ↑ for high", "Hold ↓ for low"] },
      { action: "High centre / stay low", keys: ["↑", "↓", "Space"] },
      PAUSE,
    ],
  },
  "power-link": {
    goal: "Rotate the pipes until power reaches every bulb, on five boards.",
    steps: [
      "Rotate tiles so every pipe connects to the violet core.",
      "A board is solved when every tile is powered and no connector is left open. Red sparks mark loose ends.",
      "Undo reverts your last rotation but doesn't refund the move.",
      "On Hard, the last two boards wrap: a pipe leaving one edge continues on the opposite edge.",
    ],
    scoring: [
      "Per board: a base (Easy 150, Normal 300, Hard 500), plus a speed bonus that shrinks toward the par time.",
      "Efficiency bonus of half the base if you use no more rotations than par.",
    ],
    controls: [
      { action: "Rotate clockwise", keys: ["Space", "Enter"], pointer: "Click or tap a tile" },
      { action: "Rotate counter-clockwise", keys: ["Shift + Space"], pointer: "Right click or long-press" },
      { action: "Move the cursor", keys: [...ARROWS, ...WASD] },
      { action: "Undo last rotation", keys: ["Z"] },
      PAUSE,
    ],
  },
  "sky-glide": {
    goal: "Fly through as many tower gaps as you can.",
    steps: [
      "Give the glider a lift; gravity pulls it down the rest of the time.",
      "Fly through the gap in each pair of towers.",
      "Touching a tower or the ground ends the run.",
      "Every 5 points the speed rises and the gaps narrow.",
    ],
    scoring: ["1 point per gap."],
    controls: [
      { action: "Lift, start", keys: ["Space", "↑", "W"], pointer: "Click or tap anywhere" },
      PAUSE,
    ],
  },
  "neon-serpent": {
    goal: "Grow the serpent as long as you can without crashing.",
    steps: [
      "Steer the serpent to eat red orbs.",
      "A golden star appears after every 5 orbs and vanishes after a few seconds.",
      "The serpent speeds up as it grows.",
      "Hitting a wall or your own body ends the run.",
    ],
    scoring: ["Red orb: 10 points.", "Golden star: 50 points."],
    controls: [
      { action: "Steer", keys: [...ARROWS, ...WASD], pointer: "Tap the side you want to turn toward, or use the d-pad" },
      PAUSE,
    ],
  },
  "nova-strike": {
    goal: "Survive the waves and shoot down as many enemies as you can.",
    steps: [
      "Your ship fires automatically. Hold Space for a faster fire rate.",
      "Enemy shots and collisions cost a life. You have 3, with brief invulnerability after a hit.",
      "Pick up S for a shield that absorbs one hit, and W for a 10-second spread shot.",
      "Waves grow larger and faster over time.",
    ],
    scoring: ["Drone: 10. Diver: 20. Turret: 40."],
    controls: [
      { action: "Move the ship", keys: [...ARROWS, ...WASD], pointer: "Drag anywhere on the screen" },
      { action: "Rapid fire", keys: ["Hold Space"] },
      PAUSE,
    ],
  },
  "sudoku-zen": {
    goal: "Fill the grid so every row, column and 3×3 box has the digits 1 to 9.",
    steps: [
      "Select a cell and enter a digit.",
      "Correct digits lock in place.",
      "A digit that doesn't match the solution shows in red and counts as a mistake. Three mistakes end the run.",
      "Turn on Notes to pencil in candidates.",
    ],
    scoring: [
      "Solve the puzzle: a base of 1000 / 2000 / 3000 by difficulty, plus a time bonus.",
      "Minus 250 per mistake.",
    ],
    controls: [
      { action: "Select a cell", keys: ARROWS, pointer: "Click or tap" },
      { action: "Enter a digit", keys: ["1–9"], pointer: "On-screen number pad" },
      { action: "Clear a cell", keys: ["Backspace", "Delete", "0"], pointer: "Erase" },
      { action: "Toggle notes", keys: ["N"], pointer: "Notes button" },
      PAUSE,
    ],
  },
  "spin-rally": {
    goal: "Win the game: first to 11 points, by two clear.",
    steps: [
      "Move the paddle; the ball is struck automatically when your paddle meets it after it bounces on your side.",
      "A dashed ring shows where the incoming ball is relative to your paddle.",
      "Swing up through the ball for topspin, down for backspin, sideways to angle it.",
      "Meet the ball early for cross-court, or let it come to you for down the line.",
      "On high balls the paddle glows gold: smash it.",
    ],
    scoring: [
      "Point won: 100.",
      "Longest rally: 20 per hit, up to 30 hits.",
      "Winning the game: 1000. Games are capped at 15 points.",
    ],
    notes: ["Extreme timing, or scraping very low balls, can find the net or go long."],
    controls: [
      { action: "Move the paddle", keys: [...ARROWS, ...WASD], pointer: "Move the mouse, or drag" },
      { action: "Topspin / backspin", keys: ["↑", "W", "↓", "S"], pointer: "Move up or down as you meet the ball" },
      { action: "Smash a high ball", keys: ["Space"], pointer: "Flick upward" },
      { action: "Serve", keys: ["Space", "Enter"], pointer: "Tap or click" },
      PAUSE,
    ],
  },
  "tic-tac-toe-arena": {
    goal: "Win 3 rounds before the computer does.",
    steps: [
      "You are X. Take turns placing marks on the 3×3 grid.",
      "Three in a row, column or diagonal wins the round.",
      "The starting player alternates each round.",
      "For a live match against a person, open the Multiplayer lobby.",
    ],
    scoring: ["Round won: 100 points. Drawn round: 30.", "Winning the match: 200 extra."],
    controls: [
      { action: "Place a mark", keys: ["1–9"], pointer: "Click or tap a cell" },
      { action: "Move the cursor, then place", keys: [...ARROWS, ...WASD, "Space", "Enter"] },
      PAUSE,
    ],
  },
  "mind-quest": {
    goal: "Get at least 10 of 15 questions right.",
    steps: [
      "Read the question and pick one of four answers before the timer runs out.",
      "Each lifeline can be used once per run: 50:50 removes two wrong answers, +10s adds ten seconds.",
      "After each answer, read the explanation. It moves on by itself after a few seconds.",
    ],
    scoring: [
      "Correct answer: 100, 150 or 200 by the question's level, plus up to 100 for speed.",
      "3, 5 or 8 in a row raise the multiplier to ×1.2, ×1.5 or ×2.",
      "A wrong answer or timeout scores nothing and resets the streak.",
    ],
    controls: [
      { action: "Answer", keys: ["1–4", "A–D"], pointer: "Click or tap an answer" },
      { action: "50:50 lifeline", keys: ["F"], pointer: "50:50 button" },
      { action: "+10 seconds lifeline", keys: ["T"], pointer: "+10s button" },
      { action: "Continue", keys: ["Enter", "Space"], pointer: "Continue button" },
      PAUSE,
    ],
  },
  "word-forge": {
    goal: "Unscramble at least 7 of 10 words before time runs out.",
    steps: [
      "Use the category hint and the letter count to rebuild each scrambled word.",
      "Place tiles into the slots in order. The word is checked as soon as every slot is filled.",
      "Wrong words shake and clear so you can try again.",
      "Hint locks the next correct letter in place, up to 2 per word. Skip gives up the word for 0 points.",
    ],
    scoring: [
      "50 per letter, plus 5 per second left on the clock.",
      "Each hint costs 40 points. Running out of time scores 0 for that word.",
    ],
    controls: [
      { action: "Place a tile", keys: ["Type the letter"], pointer: "Click or tap a tile" },
      { action: "Send a tile back", keys: ["Backspace"], pointer: "Tap it in the slots" },
      { action: "Check the word", keys: ["Enter"], pointer: "Forge it (or automatic when full)" },
      { action: "Shuffle tiles", keys: ["Space"], pointer: "Shuffle" },
      { action: "Hint (−40 points)", keys: ["1"], pointer: "Hint" },
      { action: "Clear slots / skip word", keys: ["Delete", "0"], pointer: "Clear and Skip buttons" },
      { action: "Next word", keys: ["Enter", "Space"], pointer: "Click the result card" },
      { action: "Pause", keys: ["Esc"], pointer: "Pause button in the top bar" },
    ],
  },
  "globe-trotter": {
    goal: "Get at least 8 of 12 geography questions right.",
    steps: [
      "Pick the right answer before the timer runs out.",
      "After each question, read the \"Did you know?\" card and continue. It also moves on by itself after a few seconds.",
    ],
    scoring: [
      "Correct answer: 100, plus a speed bonus of up to 100.",
      "Streak multiplier: ×1.25 from 3 in a row, ×1.5 from 5, ×2 from 8.",
      "A wrong answer or running out of time resets the streak.",
    ],
    controls: [
      { action: "Choose an answer", keys: ["1–6", "A–F"], pointer: "Click or tap an option" },
      { action: "Continue", keys: ["Enter", "Space"], pointer: "Continue button" },
      PAUSE,
    ],
  },
};

export function guideFor(slug: string): GameGuide | null {
  return GAME_GUIDES[slug] ?? null;
}
