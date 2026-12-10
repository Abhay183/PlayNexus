/**
 * Template-based ball commentary (MIRRORED – see types.ts). Lines are chosen with the
 * match RNG so they replay identically; every line reflects what actually happened.
 */
import type { Rng } from "./rng";
import type { Delivery, DismissalKind, FieldingPlay, Footwork, Review } from "./types";

export interface CommentaryInput {
  bowler: string;
  batter: string;
  delivery: Delivery;
  runs: number;
  extras: { kind: "wd" | "nb" | "b" | "lb"; runs: number } | null;
  boundary: 4 | 6 | null;
  wicket: { kind: DismissalKind; batter: string; fielder: string | null; bowlerCaught: boolean; keeperCaught: boolean } | null;
  region: string | null;
  freeHit: boolean;
  freeHitSaved: boolean;
  milestone: string | null;
  /** v3: the user's stroke (adds the shot name to boundary lines). */
  shot?: "defend" | "ground" | "loft" | "drive" | "cut" | "pull" | "sweep";
  /** v4: the fielding play on this ball and the fielder's short name. */
  fielding?: { play: FieldingPlay; fielder: string };
  /** v5: footwork, running call and review details (absent before engine v5 – the lines are then unchanged). */
  v5?: { review: Review | null; appeal: "lbw" | "caught" | null; foot: Footwork | null; pushed: boolean; declined: number; reviewBatter: string | null };
}

const fill = (t: string, v: Record<string, string>) => t.replace(/\{(\w+)\}/g, (_, k: string) => v[k] ?? "");

const T = {
  six: [
    "SIX! {bat} launches it over {region}.",
    "SIX! Out of the screws – {bat} sends that sailing over {region}.",
    "That's huge! {bat} clears {region} with ease.",
    "SIX! {bat} picks the {kind} early and deposits it over {region}.",
  ],
  four: [
    "FOUR! {bat} threads it through {region}.",
    "FOUR! Timed to perfection, races away past {region}.",
    "FOUR! {bat} finds the gap at {region} – no stopping that.",
    "Cracking shot! Through {region} for four.",
  ],
  three: ["{bat} pushes it into the deep at {region}, they hustle back for three.", "Good running – three to {region}."],
  two: ["{bat} works it to {region} and comes back for two.", "Placed into the gap at {region}, two runs.", "Hard running – two to {region}."],
  one: ["{bat} nudges it to {region} for a single.", "Dropped into {region}, quick single.", "Pushed to {region}, they take one.", "Worked to {region} for one."],
  dot: [
    "{bowl} to {bat}, defended solidly.",
    "Beaten! {bat} plays and misses.",
    "Dot ball – {bat} can't get it away.",
    "{bat} blocks it back to {bowl}.",
    "Good delivery from {bowl}, no run.",
    "Straight to the fielder, no run.",
  ],
  wide: ["Wide called – {bowl} loses the line {line}.", "That's a wide, {line}.", "Too far {line}, the umpire signals wide."],
  wideFive: ["Wide – and it beats the keeper too! Five wides."],
  noBall: ["No-ball! {bowl} {nbWhy}. Free hit coming up.", "Called no-ball – {nbWhy}. Free hit next."],
  bye: ["{bat} misses, it beats the keeper – {n} bye{s}.", "Byes – {n} run{s} as it sneaks past the keeper."],
  legBye: ["Off the pad – {n} leg-bye{s}.", "Leg-bye{s}, {n} run{s} as it deflects off the thigh pad."],
  freeHitSaved: ["Would have been out – but it's a free hit! {bat} survives."],
  wkt: {
    bowled: ["BOWLED! {bowl} knocks the stumps over – {bat} has to go.", "Timber! {bat} is bowled by {bowl}.", "Bowled him! Through the gate and {bat} is gone."],
    lbw: ["LBW! Plumb in front – {bat} is out.", "Trapped in front! {bowl} gets {bat} leg before.", "The finger goes up – {bat} lbw to {bowl}."],
    caught: ["OUT! {bat} picks out {field} – caught.", "Caught! {field} takes a good catch and {bat} departs.", "Gone! {bat} holes out to {field}.", "Taken! {field} pouches it, {bat} has to walk."],
    caughtKeeper: ["Edged and taken! {field} gloves it behind – {bat} is out.", "Nicked off! Caught behind by {field}."],
    caughtBowler: ["Caught and bowled! {bowl} holds on – {bat} is gone."],
    stumped: ["STUMPED! {bat} is lured down the track and {field} does the rest.", "Stumped! Quick work by {field}, {bat} is out of his ground."],
    run_out: ["RUN OUT! Direct hit from {field} – {bat} is short.", "Run out! Mix-up in the middle and {bat} has to go.", "Run out – {field} is quick to the ball and {bat} is caught short."],
    hit_wicket: ["HIT WICKET! {bat} goes back too far and dislodges the bails.", "Oh dear – {bat} treads on the stumps. Hit wicket, {bowl} gets the wicket."],
  },
  /** v3 user strokes: "{bat} {verb} …" for boundaries. */
  shotSix: { drive: "lofts the drive", cut: "upper-cuts", pull: "pulls", sweep: "slog-sweeps" } as Record<string, string>,
  shotFour: { drive: "drives", cut: "cuts", pull: "pulls", sweep: "sweeps", ground: "punches" } as Record<string, string>,
};

/** v4 fielding lines ({field} = fielder, {region} = where it happened, {at} = "at deep cover" / "behind the stumps", {n}/{s} = runs). */
const F = {
  catch: {
    regulation: ["OUT! {bat} picks out {field} {at} – a simple catch.", "Caught! {field} settles under it {at}. {bat} has to go.", "Straight down the throat of {field} {at}. {bat} is gone."],
    diving: ["WHAT A CATCH! {field} flings himself full length {at} and comes up with the ball. {bat} can't believe it.", "Taken at full stretch! {field} dives {at} – {bat} is out.", "Stunning grab by {field}, horizontal {at}. {bat} departs."],
    running: ["{field} covers a lot of ground from {region}, keeps his eyes on it and holds on! {bat} is out.", "Long run, safe hands – {field} takes it on the move {at}. {bat} goes.", "Skied! {field} charges in from {region} and pouches it. {bat} has to walk."],
    boundary: ["Caught on the rope! {field} judges it perfectly {at}, toes inside the line. {bat} is gone.", "{bat} went for the big one but {field} takes it right on the boundary {at}!", "Juggled, then held – {field} keeps his balance at the rope {at}. Out!"],
    keeper: ["Edged and taken! {field} gloves it behind – {bat} is out.", "Nicked off! Caught behind by {field}.", "Thin edge, and {field} makes no mistake behind the stumps. {bat} goes."],
    caught_and_bowled: ["Caught and bowled! {bowl} holds on – {bat} is gone.", "Return catch! {bowl} sticks out a hand in his follow-through and it sticks. {bat} is out."],
  },
  dropped: {
    sitter: ["DROPPED! That's a sitter – {field} puts it down {at}. {bat} gets a life.", "Oh no! {field} spills a straightforward chance {at}. {bat} survives."],
    regulation: ["Dropped! {field} gets two hands to it {at} but it pops out. {bat} lives on.", "Put down! A regulation chance to {field} {at} goes begging."],
    hard: ["Dropped! {field} dives {at}, gets a hand to it, can't hold on. A tough chance.", "Half a chance – {field} {at} gets there but it bursts through his fingers. {bat} survives."],
  },
  droppedRuns: ["They scamper {n} run{s}.", "{n} run{s} taken while the ball was loose."],
  boundarySave: ["Brilliant save on the rope! {field} slides {at} and flicks it back – they run {n}.", "Superb athleticism from {field} {at}: dives, palms it in before touching the rope. {n} run{s}.", "Saved! {field} hunts it down {at} and keeps it to {n}."],
  divingStop: ["Superb stop! {field} dives {at} and saves {saved} – {runsText}.", "Full-length dive from {field} {at} cuts it off. {runsText}."],
  misfield: ["Misfield {at}! {field} lets it through his hands – an extra run.", "Fumbled by {field} {at}, and they come back for another."],
  misfieldRope: ["Misfield! It goes through {field} {at} and runs away to the boundary. Four."],
  runOutHit: {
    direct: ["Direct hit! {field} swoops from {region} and breaks the stumps – {bat} is short of his ground!", "Bullseye! {field} throws down the stumps from {region}. {bat} is run out."],
    relay: ["Run out! {field} gets the ball in quickly from {region} and the bails come off – {bat} is gone.", "Mix-up in the middle and {field} makes them pay with a flat throw from {region}. {bat} is run out."],
  },
  runOutMiss: {
    direct: ["{field} has a shy at the stumps from {region} and misses – {bat} would have been gone!", "Missed! {field} goes for the direct hit from {region}; a hit and that was out."],
    relay: ["Fumbled! The throw from {field} {at} beats the bowler's hands – a run-out chance goes begging.", "Should have been a run out – {field}'s throw from {region} is wide of the stumps."],
  },
  beaten: ["FOUR! {field} gives chase towards {region} but it beats him to the rope.", "FOUR! {field} dives {at} – just too late, it's over the line.", "FOUR! No stopping that one, {field} {at} can only watch it go."],
};

const LINE_WORDS: Record<string, string> = { "wide-off": "outside off", "down-leg": "down the leg side", off: "outside off", middle: "outside off", leg: "down the leg side" };

/** v5 lines: footwork, running calls, appeals, third umpire and DRS ({bat} / {bowl} / {who} = the batter involved). */
const V5 = {
  foot: {
    advance: ["{bat} dances down the track.", "{bat} skips out to meet it.", "Down the pitch comes {bat}."],
    back: ["{bat} goes deep in the crease.", "{bat} rocks back.", "Right back on the stumps, {bat}."],
    across: ["{bat} shuffles across his stumps.", "{bat} walks across to the off side.", "{bat} moves across, eyeing the leg side."],
  } as Record<string, string[]>,
  pushed: ["They push hard and come back for the extra run!", "Pushed for the extra – they make it comfortably.", "Excellent running – turning one into two."],
  declined: ["{bat} sends his partner back – no run.", "No run called, they stay put.", "Hand up from {bat}: no run."],
  appeal: {
    lbw: ["Big appeal for LBW – not out, says the umpire.", "Huge shout for leg before, turned down."],
    caught: ["Appeal for caught behind – the umpire is unmoved.", "They go up for the nick, not out."],
  } as Record<string, string[]>,
  tvOut: {
    run_out: ["Sent upstairs… the replays show {who} short of the crease – OUT!", "Third umpire: {who} is short by a whisker. Run out!"],
    stumped: ["Referred to the third umpire for the stumping… back foot in the air – OUT!", "Upstairs for the stumping – {who} didn't get back in time. OUT!"],
  } as Record<string, string[]>,
  tvNotOut: {
    run_out: ["Tight run – the third umpire takes a look… {who} made his ground. NOT OUT.", "Close call referred upstairs: bat grounded in time, {who} is safe."],
    stumped: ["Stumping appeal, sent upstairs… {who} had his foot back in. NOT OUT.", "The third umpire checks the stumping – foot grounded, NOT OUT."],
  } as Record<string, string[]>,
};

const TRACK_WORDS = {
  pitching: { in_line: "pitching in line", outside_off: "pitching outside off", outside_leg: "pitching outside leg" },
  impact: { in_line: "impact in line", outside: "impact outside the line", umpires_call: "impact umpire's call" },
  wickets: { hitting: "hitting the stumps", missing: "missing the stumps", umpires_call: "wickets umpire's call" },
} as const;

/** The v5 sentence for a DRS review on this ball. */
function drsLine(r: Extract<Review, { kind: "drs" }>, who: string): string {
  const what = r.decision === "lbw" ? "LBW" : "caught";
  const opener = r.onField === "out"
    ? `Given out ${what}, ${who} reviews.`
    : `Not out on the field – the fielding side review the ${r.decision === "lbw" ? "LBW" : "caught behind"} shout.`;
  const tech = r.tracking
    ? `Ball tracking: ${TRACK_WORDS.pitching[r.tracking.pitching]}, ${TRACK_WORDS.impact[r.tracking.impact]}, ${TRACK_WORDS.wickets[r.tracking.wickets]}.`
    : r.edge ? "UltraEdge shows a spike as the ball passes the bat." : "UltraEdge: flat line – no bat involved.";
  const verdict = r.result === "overturned"
    ? (r.onField === "out" ? `Decision overturned – ${who} survives!` : `Overturned – ${who} has to go!`)
    : r.result === "umpires_call"
      ? `Umpire's call – the decision stands and the review is retained (${r.reviewsLeft} left).`
      : `The on-field call stands – review lost (${r.reviewsLeft} left).`;
  return `${opener} ${tech} ${verdict}`;
}

/** v5 extras around the base line (footwork before, running / appeal / review after). */
function v5Wrap(base: string, c: CommentaryInput, v: Record<string, string>, rng: Rng): string {
  const x = c.v5!;
  const parts: string[] = [];
  if (x.foot && x.foot !== "stay") parts.push(fill(rng.pick(V5.foot[x.foot]), v));
  parts.push(base);
  if (x.pushed) parts.push(rng.pick(V5.pushed));
  if (x.declined > 0 && !c.wicket && !c.boundary) parts.push(fill(rng.pick(V5.declined), v));
  const who = x.reviewBatter ?? v.bat;
  const r = x.review;
  if (r?.kind === "third_umpire") parts.push(fill(rng.pick((r.out ? V5.tvOut : V5.tvNotOut)[r.for]), { ...v, who }));
  else if (r?.kind === "drs") parts.push(drsLine(r, who));
  else if (x.appeal) parts.push(rng.pick(V5.appeal[x.appeal]));
  return parts.join(" ");
}

/** Builds a short, accurate commentary line for one delivery. */
export function commentaryLine(c: CommentaryInput, rng: Rng): string {
  const line = commentaryBase(c, rng);
  if (!c.v5) return line;
  const v = { bat: c.batter, bowl: c.bowler };
  return v5Wrap(line, c, v, rng);
}

function commentaryBase(c: CommentaryInput, rng: Rng): string {
  const kind = c.delivery.kind.replace(/_/g, " ").replace("wrong un", "wrong'un");
  const v: Record<string, string> = { bat: c.batter, bowl: c.bowler, region: c.region ?? "the deep", kind, line: LINE_WORDS[c.delivery.line] ?? "outside off" };
  const parts: string[] = [];
  if (c.freeHit) parts.push("Free hit.");
  if (c.extras?.kind === "wd") {
    parts.push(fill(rng.pick(c.extras.runs >= 5 ? T.wideFive : T.wide), v));
    return parts.join(" ");
  }
  if (c.extras?.kind === "nb") {
    v.nbWhy = c.delivery.length === "bouncer" ? "second bouncer of the over" : c.delivery.length === "full_toss" ? "high full toss above the waist" : "overstepped";
    parts.push(fill(rng.pick(T.noBall), v));
  }
  const fp = c.fielding?.play;
  if (fp && c.fielding) {
    // Catches / drops by the keeper or the bowler: "behind the stumps" / "in his follow-through" reads better than the region name.
    const region = c.region ?? "the deep";
    const at = c.region === "the keeper" ? "behind the stumps" : c.region === "the bowler" ? "in his follow-through" : `at ${region}`;
    const fv: Record<string, string> = { ...v, field: c.fielding.fielder, region, at, n: String(c.runs), s: c.runs === 1 ? "" : "s" };
    if (c.wicket) fv.bat = c.wicket.batter;
    let line: string | null = null;
    if (fp.kind === "catch" && c.wicket?.kind === "caught") line = fill(rng.pick(F.catch[fp.style]), fv);
    else if (fp.kind === "run_out_chance" && fp.hit && c.wicket?.kind === "run_out") line = fill(rng.pick(fp.direct ? F.runOutHit.direct : F.runOutHit.relay), fv);
    else if (!c.wicket) {
      if (fp.kind === "dropped") line = fill(rng.pick(F.dropped[fp.chance]), fv) + (c.runs ? " " + fill(rng.pick(F.droppedRuns), fv) : "");
      else if (fp.kind === "boundary_save") line = fill(rng.pick(F.boundarySave), fv);
      else if (fp.kind === "diving_stop") line = fill(rng.pick(F.divingStop), { ...fv, saved: fp.saved === 1 ? "a run" : `${fp.saved} runs`, runsText: c.runs ? `just ${c.runs} run${c.runs === 1 ? "" : "s"}` : "no run" });
      else if (fp.kind === "misfield") line = fill(rng.pick(c.boundary === 4 ? F.misfieldRope : F.misfield), fv);
      else if (fp.kind === "run_out_chance" && !fp.hit) line = fill(rng.pick(fp.direct ? F.runOutMiss.direct : F.runOutMiss.relay), fv) + (c.runs ? ` ${c.runs === 1 ? "One" : "Two"} run${c.runs === 1 ? "" : "s"}.` : "");
      else if (fp.kind === "beaten" && c.boundary === 4) line = fill(rng.pick(F.beaten), fv);
    }
    if (line) {
      parts.push(line);
      if (c.milestone) parts.push(c.milestone);
      return parts.join(" ");
    }
  }
  if (c.wicket) {
    v.field = c.wicket.fielder ?? "the fielder";
    v.bat = c.wicket.batter;
    let pool = T.wkt[c.wicket.kind];
    if (c.wicket.kind === "caught" && c.wicket.bowlerCaught) pool = T.wkt.caughtBowler;
    else if (c.wicket.kind === "caught" && c.wicket.keeperCaught) pool = T.wkt.caughtKeeper;
    parts.push(fill(rng.pick(pool), v));
  } else if (c.freeHitSaved) {
    parts.push(fill(rng.pick(T.freeHitSaved), v));
  } else if (c.extras && (c.extras.kind === "b" || c.extras.kind === "lb")) {
    v.n = String(c.extras.runs);
    v.s = c.extras.runs === 1 ? "" : "s";
    parts.push(fill(rng.pick(c.extras.kind === "b" ? T.bye : T.legBye), v));
  } else if (c.boundary === 6 && c.shot && T.shotSix[c.shot]) parts.push(`SIX! ${c.batter} ${T.shotSix[c.shot]} it over ${v.region}.`);
  else if (c.boundary === 4 && c.shot && T.shotFour[c.shot]) parts.push(`FOUR! ${c.batter} ${T.shotFour[c.shot]} it through ${v.region}.`);
  else if (c.boundary === 6) parts.push(fill(rng.pick(T.six), v));
  else if (c.boundary === 4) parts.push(fill(rng.pick(T.four), v));
  else if (c.runs === 3) parts.push(fill(rng.pick(T.three), v));
  else if (c.runs === 2) parts.push(fill(rng.pick(T.two), v));
  else if (c.runs === 1) parts.push(fill(rng.pick(T.one), v));
  else if (!c.extras) parts.push(fill(rng.pick(T.dot), v));
  if (c.milestone) parts.push(c.milestone);
  return parts.join(" ");
}
