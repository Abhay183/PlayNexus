# 3D scene – engine v5 API additions

All new presentation methods follow the existing moment pattern: they return `Promise<PresentResult>`
(resolves once, on completion or `skip()`; `completed: false` when replaced / closed), honour reduced motion,
and hold their end state until the next ball / `endPresentation()`.

## Change of ends
- `MatchContext.end?: 0 | 1` (`over % 2`) and `MatchContext.over?` – set by `sceneContextFor()`.
- The broadcast camera always stays behind the bowler; for `end = 1` the stadium dressing (pavilion, big screen,
  sight-screens, stands, floodlights, sun/shadows) turns 180° about the centre of the ground. Field positions stay
  relative to the batter. Umpires keep their ends: the bowler's-end umpire of one over is at square leg in the next.

## Methods
```ts
overChange(o: { over: number; nextBowler?: string | ScenePlayer; context?: MatchContext; summary?: string }): Promise<PresentResult>
thirdUmpire(review: Review, event: BallEvent, opts?: { context?: MatchContext; next?: MatchContext }): Promise<PresentResult>
drsReview(review: Review, event: BallEvent, opts?: { context?: MatchContext; next?: MatchContext }): Promise<PresentResult>
playDelivery(delivery: Delivery, opts?: { foot?: Footwork }): Promise<DeliveryTiming>
resolve(event, { ..., provisional?: boolean }) / playEventStandalone(event, { ..., provisional?: boolean })
```
- `overChange`: ~6.2 s (reduced motion 2.6 s). Fielders jog across, batters glove-punch mid-pitch, umpires change,
  cut to the new end (stadium turns under the cut), crane down into the broadcast frame; ends in the tableau of
  `context` (the next ball). `summary` (or "END OF OVER n") goes on the big screen. `hudHidden = false`.
- `thirdUmpire` (`review.kind === "third_umpire"`): call after the per-ball sequence of that event. The per-ball
  sequence of a referred ball stops at the umpire's TV sign (no WICKET overlay). The moment: slow-motion side-on
  replay with the crease line, freeze as the bails come off, big screen DECISION PENDING → OUT / NOT OUT
  (margin in cm), then (out) the celebration + walk-off, emitting WICKET / WALK_OFF / NEW_BATTER (`opts.next`).
- `drsReview` (`review.kind === "drs"`, pass the FINAL event): reviewer's "T", slow-motion replay; LBW: ball-tracking
  path (release → pitch → pad → projected to the stumps, PITCHING / IMPACT / WICKETS panels, path consistent with
  the engine's tracking verdicts); caught: UltraEdge panel (spike iff `review.edge`). Decision OUT / NOT OUT /
  UMPIRE'S CALL on screen, umpire's signal, (out) walk-off with WICKET / WALK_OFF / NEW_BATTER overlays.
- If the wrong kind of review is passed, each method forwards to the other.

## Per-ball visuals (inside the normal sequence)
- `event.appeal` (turned down): bowler / keeper / close fielders appeal, umpire shakes his head. LBW shouts hit the pad.
- Provisional decisions (`provisional: true`, REVIEW pending): the on-field call (finger / head shake) without the
  WICKET overlay or walk-off.
- An event carrying a DRS review is always played as given on the field (provisional), so the final decision is
  shown once – in `drsReview`. Call `drsReview` after it.
- `event.foot`: advance (down the track), back, across before the shot. Stumpings keep their own footwork.
- `event.run`: `"none"` → striker's hand up, partner sent back; `"push"` (2+ runs) → a dive to make the ground.
- The ball never passes through either set of stumps unless it breaks them (`routeAroundStumps` in physics.ts).

## Dev preview
`/league/dev-scene`: "Engine v5 moments" cards (real engine events: third-umpire run out / stumping out & not out,
DRS LBW / caught results, turned-down appeals, last ball of an over) with Ball / Moment / Ball + moment buttons;
Footwork and Run call selectors apply to the sample balls (variants of the real event).
