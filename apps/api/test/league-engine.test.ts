import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import {
  applyAction, buildScorecard, createMatch, DEFAULT_ROSTER, deliveryOptions, indexRoster, maxOversPerBowler, parseAction,
  parseBatInput, parseBowlInput, phaseOf, PLAYERS, replayMatch, rngFromKey, simulateMatch, suggestXI, TEAMS, TEAM_IDS, validateXI,
  type BallEvent, type Delivery, type MatchAction, type MatchConfig, type MatchState, type Overs,
} from "../src/league/engine";
import { executeDelivery } from "../src/league/engine/model";

/** Default (built-in) roster – game logic takes the roster explicitly. */
const R = DEFAULT_ROSTER;
const getPlayer = (id: string) => indexRoster(R).player(id);
const getSquad = (teamId: string) => indexRoster(R).squad(teamId);

/* ------------------------------ helpers ------------------------------ */

const sim = (i: number, overs: Overs, seed = "laws") =>
  simulateMatch({ roster: R, matchId: `m${i}`, seed, overs, difficulty: "NORMAL", home: TEAM_IDS[i % 10], away: TEAM_IDS[(i + 1 + (Math.floor(i / 10) % 9)) % 10] });

function batBot(d: Delivery, i: number) {
  const dir = d.line === "leg" || d.line === "down-leg" ? "leg" : d.line === "middle" ? "straight" : "off";
  const shot = d.length === "full" || d.length === "full_toss" ? "loft" : d.length === "yorker" ? "defend" : "ground";
  return { shot, direction: dir, timing: ((i * 37) % 160) - 80 };
}

/** Plays a whole user match with simple bots; returns the final state. */
function playUserMatch(cfg: MatchConfig, roundTrip = false): MatchState {
  let st = createMatch(cfg);
  let i = 0;
  const step = (a: MatchAction) => {
    const r = applyAction(st, a);
    if (!r.ok) throw new Error(`${a.type}: ${r.error}`);
    st = roundTrip ? (JSON.parse(JSON.stringify(r.state)) as MatchState) : r.state;
  };
  for (let guard = 0; st.pending && guard < 2000; guard++) {
    const p = st.pending;
    i++;
    if (p.kind === "TOSS") step({ type: "TOSS", call: i % 2 ? "heads" : "tails" });
    else if (p.kind === "DECIDE") step({ type: "DECIDE", choice: "bat" });
    else if (p.kind === "XI") step({ type: "XI", players: suggestXI(R, cfg.userTeam!).players });
    else if (p.kind === "BOWLER") step({ type: "BOWLER", playerId: p.eligible[i % p.eligible.length] });
    else if (p.kind === "BAT") step({ type: "BAT", input: batBot(p.delivery, i) as never });
    else if (p.kind === "BOWL") step({ type: "BOWL", input: { delivery: p.options[i % p.options.length], line: (["off", "middle", "leg", "wide-off"] as const)[i % 4], accuracy: (i % 10) / 10 } });
    else if (p.kind === "REVIEW") step({ type: "REVIEW", take: i % 2 === 0 });
  }
  return st;
}

/* ------------------------------ data ------------------------------ */

describe("league data", () => {
  it("has 10 original franchises with complete identity", () => {
    assert.equal(TEAMS.length, 10);
    assert.equal(new Set(TEAMS.map((t) => t.id)).size, 10);
    assert.equal(new Set(TEAMS.map((t) => t.short)).size, 10);
    for (const t of TEAMS) {
      assert.ok(t.name && t.city && t.motto && t.ground && t.style);
      for (const c of Object.values(t.colors)) assert.match(c, /^#[0-9A-F]{6}$/i);
    }
  });

  it("every squad has 18-20 players and can field a legal XI", () => {
    for (const t of TEAMS) {
      const squad = getSquad(t.id);
      assert.ok(squad.length >= 18 && squad.length <= 20, t.id);
      assert.ok(squad.some((p) => p.role === "WK"));
      const xi = suggestXI(R, t.id);
      assert.equal(validateXI(R, t.id, xi.players, xi.keeper), null, t.id);
    }
  });

  it("player ids and scorecard surnames are unique league-wide; ratings in 0..100", () => {
    assert.equal(new Set(PLAYERS.map((p) => p.id)).size, PLAYERS.length);
    assert.equal(new Set(PLAYERS.map((p) => p.short)).size, PLAYERS.length);
    for (const p of PLAYERS) for (const v of Object.values(p.r)) assert.ok(v >= 0 && v <= 100, p.name);
  });
});

/* ------------------------------ blocklist ------------------------------ */

/** Real, well-known cricketers (international / franchise stars). No NPL player may match or nearly match one. */
const REAL_CRICKETERS = `Sachin Tendulkar,Virat Kohli,Rohit Sharma,Mahendra Singh Dhoni,MS Dhoni,Sourav Ganguly,Rahul Dravid,Virender Sehwag,Gautam Gambhir,Yuvraj Singh,Suresh Raina,
Harbhajan Singh,Anil Kumble,Zaheer Khan,Jasprit Bumrah,Mohammed Shami,Mohammed Siraj,Bhuvneshwar Kumar,Hardik Pandya,Krunal Pandya,Ravindra Jadeja,Ravichandran Ashwin,
Shikhar Dhawan,KL Rahul,Lokesh Rahul,Rishabh Pant,Shubman Gill,Shreyas Iyer,Ishan Kishan,Suryakumar Yadav,Sanju Samson,Yashasvi Jaiswal,Ruturaj Gaikwad,Axar Patel,
Kuldeep Yadav,Yuzvendra Chahal,Washington Sundar,Shardul Thakur,Deepak Chahar,Rahul Chahar,Umesh Yadav,Ishant Sharma,Arshdeep Singh,Avesh Khan,Prasidh Krishna,
Mukesh Kumar,Tilak Varma,Rinku Singh,Shivam Dube,Venkatesh Iyer,Nitish Rana,Prithvi Shaw,Mayank Agarwal,Ajinkya Rahane,Cheteshwar Pujara,Hanuma Vihari,Dinesh Karthik,
Parthiv Patel,Wriddhiman Saha,Kedar Jadhav,Ambati Rayudu,Robin Uthappa,Manish Pandey,Karun Nair,Varun Chakravarthy,Ravi Bishnoi,Harshal Patel,Thangarasu Natarajan,
Mohit Sharma,Navdeep Saini,Khaleel Ahmed,Deepak Hooda,Rajat Patidar,Abhishek Sharma,Dhruv Jurel,Sai Sudharsan,Nitish Kumar Reddy,Mayank Yadav,Harshit Rana,Riyan Parag,
Devdutt Padikkal,Sarfaraz Khan,Akash Deep,Umran Malik,Vijay Shankar,Rahul Tewatia,Rahul Tripathi,Kapil Dev,Sunil Gavaskar,Ravi Shastri,Mohammad Azharuddin,
Javagal Srinath,Venkatesh Prasad,VVS Laxman,Irfan Pathan,Yusuf Pathan,Ashish Nehra,Ajit Agarkar,Murali Vijay,Piyush Chawla,Amit Mishra,Pragyan Ojha,Munaf Patel,
Praveen Kumar,Sandeep Sharma,Jaydev Unadkat,Chetan Sakariya,Tushar Deshpande,Yash Dayal,Shahbaz Ahmed,Abhishek Porel,Shashank Singh,Ashutosh Sharma,Ayush Badoni,
Vaibhav Suryavanshi,Ayush Mhatre,Priyansh Arya,Prabhsimran Singh,Jitesh Sharma,Anuj Rawat,Mahipal Lomror,Kamlesh Nagarkoti,Shivam Mavi,Kartik Tyagi,Arjun Tendulkar,
Sameer Rizvi,Vinod Kambli,Dilip Vengsarkar,Kiran More,Sandeep Patil,Bishan Bedi,Erapalli Prasanna,Salim Durani,Pravin Tambe,Mandeep Singh,Siddarth Kaul,Basil Thampi,
Ricky Ponting,Steve Smith,David Warner,Pat Cummins,Mitchell Starc,Josh Hazlewood,Glenn Maxwell,Aaron Finch,Shane Warne,Glenn McGrath,Adam Gilchrist,Matthew Hayden,
Michael Clarke,Travis Head,Marnus Labuschagne,Mitchell Marsh,Marcus Stoinis,Cameron Green,Adam Zampa,Nathan Lyon,Tim David,Josh Inglis,Jake Fraser-McGurk,Matthew Wade,
Shaun Marsh,Brett Lee,Shane Watson,Michael Hussey,Andrew Symonds,Usman Khawaja,Alex Carey,Nathan Coulter-Nile,Kane Richardson,Jhye Richardson,Daniel Sams,Ashton Agar,
Chris Lynn,Ben Cutting,Dan Christian,Spencer Johnson,Nathan Ellis,Riley Meredith,Sean Abbott,Xavier Doherty,Brad Hogg,Joe Root,Ben Stokes,Jos Buttler,Jofra Archer,
Jonny Bairstow,Eoin Morgan,Kevin Pietersen,Andrew Flintoff,James Anderson,Stuart Broad,Moeen Ali,Adil Rashid,Liam Livingstone,Sam Curran,Tom Curran,Harry Brook,Phil Salt,
Mark Wood,Chris Woakes,Jason Roy,Alex Hales,Dawid Malan,Chris Jordan,Reece Topley,Will Jacks,Ben Duckett,Zak Crawley,Ollie Pope,Jamie Overton,Craig Overton,Tymal Mills,
David Willey,Liam Plunkett,Ravi Bopara,Jamie Smith,Gus Atkinson,Brydon Carse,Rehan Ahmed,Tom Banton,Ollie Robinson,Jack Leach,Saqib Mahmood,Luke Wood,Vikram Solanki,
AB de Villiers,Jacques Kallis,Dale Steyn,Faf du Plessis,Quinton de Kock,Kagiso Rabada,Anrich Nortje,Hashim Amla,Graeme Smith,David Miller,Heinrich Klaasen,Aiden Markram,
Tabraiz Shamsi,Keshav Maharaj,Lungi Ngidi,Marco Jansen,Gerald Coetzee,Rassie van der Dussen,Tristan Stubbs,Dewald Brevis,Morne Morkel,Albie Morkel,JP Duminy,Imran Tahir,
Chris Morris,Wayne Parnell,Reeza Hendricks,Temba Bavuma,Ryan Rickelton,Kyle Verreynne,Nandre Burger,Lizaad Williams,Stiaan van Zyl,Kane Williamson,Brendon McCullum,
Ross Taylor,Trent Boult,Tim Southee,Martin Guptill,Devon Conway,Daryl Mitchell,Glenn Phillips,Mitchell Santner,Lockie Ferguson,Rachin Ravindra,Ish Sodhi,Matt Henry,
Kyle Jamieson,Jimmy Neesham,Colin Munro,Colin de Grandhomme,Tom Latham,Finn Allen,Adam Milne,Corey Anderson,Daniel Vettori,Michael Bracewell,Tim Seifert,Will Young,
Mark Chapman,Chris Gayle,Kieron Pollard,Dwayne Bravo,Andre Russell,Sunil Narine,Nicholas Pooran,Shimron Hetmyer,Jason Holder,Brian Lara,Shai Hope,Rovman Powell,
Alzarri Joseph,Shamar Joseph,Romario Shepherd,Akeal Hosein,Obed McCoy,Evin Lewis,Lendl Simmons,Darren Sammy,Marlon Samuels,Carlos Brathwaite,Sheldon Cottrell,Kemar Roach,
Fabian Allen,Gudakesh Motie,Brandon King,Johnson Charles,Kyle Mayers,Odean Smith,Oshane Thomas,Dwayne Smith,Sherfane Rutherford,Kumar Sangakkara,Mahela Jayawardene,
Lasith Malinga,Muttiah Muralitharan,Sanath Jayasuriya,Tillakaratne Dilshan,Angelo Mathews,Wanindu Hasaranga,Maheesh Theekshana,Matheesha Pathirana,Dasun Shanaka,
Kusal Mendis,Kusal Perera,Pathum Nissanka,Charith Asalanka,Dushmantha Chameera,Thisara Perera,Nuwan Kulasekara,Ajantha Mendis,Dhananjaya de Silva,Dilshan Madushanka,
Bhanuka Rajapaksa,Kamindu Mendis,Danushka Gunathilaka,Sachithra Senanayake,Pramodya Wickramasinghe,Babar Azam,Shaheen Shah Afridi,Shaheen Afridi,Mohammad Rizwan,
Shadab Khan,Haris Rauf,Naseem Shah,Fakhar Zaman,Imad Wasim,Shoaib Malik,Shahid Afridi,Wasim Akram,Waqar Younis,Shoaib Akhtar,Inzamam-ul-Haq,Younis Khan,Misbah-ul-Haq,
Mohammad Amir,Mohammad Hafeez,Saeed Ajmal,Umar Gul,Sarfaraz Ahmed,Abdul Razzaq,Kamran Akmal,Umar Akmal,Asif Ali,Iftikhar Ahmed,Mohammad Nawaz,Hasan Ali,Saim Ayub,
Abrar Ahmed,Imran Khan,Junaid Khan,Rashid Khan,Mohammad Nabi,Mujeeb Ur Rahman,Rahmanullah Gurbaz,Ibrahim Zadran,Najibullah Zadran,Fazalhaq Farooqi,Naveen-ul-Haq,
Azmatullah Omarzai,Gulbadin Naib,Noor Ahmad,Hazratullah Zazai,Karim Janat,Asghar Afghan,Hashmatullah Shahidi,Rahmat Shah,Qais Ahmad,Fareed Ahmad,Shakib Al Hasan,
Tamim Iqbal,Mushfiqur Rahim,Mustafizur Rahman,Litton Das,Mehidy Hasan Miraz,Taskin Ahmed,Soumya Sarkar,Najmul Hossain Shanto,Towhid Hridoy,Shoriful Islam,
Mashrafe Mortaza,Rubel Hossain,Anamul Haque,Enamul Haque,Sikandar Raza,Andy Flower,Heath Streak,Brendan Taylor,Paul Stirling,Kevin O'Brien,Josh Little,Sandeep Lamichhane,
Kushal Bhurtel,Roelof van der Merwe,Bas de Leede,Max O'Dowd,Scott Edwards,Paul van Meekeren,Logan van Beek,Richie Berrington,George Munsey,Mark Watt,Kyle Coetzer,Calum MacLeod`
  .split(",").map((s) => s.trim()).filter(Boolean);

const BANNED_TERMS = ["ipl", "indian premier league", "mumbai indians", "super kings", "royal challengers", "knight riders", "capitals", "punjab kings", "rajasthan royals",
  "sunrisers", "super giants", "titans", "orange cap", "purple cap", "royals", "daredevils", "warriors", "strikers", "scorchers", "sixers", "thunder", "heat", "hurricanes",
  "renegades", "qalandars", "zalmi", "gladiators", "sultans", "tridents", "patriots", "invincibles", "originals", "rockets", "phoenix", "superchargers", "unicorns", "orcas", "vipers"];

const norm = (s: string) => s.toLowerCase().replace(/[^a-z ]/g, "").replace(/\s+/g, " ").trim();
function lev(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}

describe("name blocklist (no real cricketers, no real franchises)", () => {
  it("has a substantial blocklist", () => assert.ok(REAL_CRICKETERS.length > 350));
  it("no player matches or nearly matches a real cricketer", () => {
    const real = REAL_CRICKETERS.map(norm).map((n) => ({ full: n, first: n.split(" ")[0], last: n.split(" ").slice(-1)[0] }));
    for (const p of PLAYERS) {
      const n = norm(p.name);
      const first = n.split(" ")[0], last = n.split(" ").slice(-1)[0];
      for (const r of real) {
        assert.ok(lev(n, r.full) > 2, `${p.name} ≈ ${r.full}`);
        assert.ok(!(last === r.last && (first.slice(0, 3) === r.first.slice(0, 3) || lev(first, r.first) <= 2)), `${p.name} ≈ ${r.full}`);
      }
    }
  });
  it("team names, grounds and mottos avoid real league / franchise / award names", () => {
    for (const t of TEAMS) {
      const text = norm(`${t.name} ${t.short} ${t.city} ${t.ground} ${t.motto}`);
      for (const b of BANNED_TERMS) assert.ok(!new RegExp(`\\b${b}\\b`).test(text), `${t.name} contains "${b}"`);
    }
  });
});

/* ------------------------------ laws ------------------------------ */

describe("match laws (invariants over simulated matches)", () => {
  const matches: MatchState[] = [];
  for (const overs of [2, 5, 10, 20] as Overs[]) for (let i = 0; i < 120; i++) matches.push(sim(i, overs));

  it("bowler limits: ceil(overs/5) per bowler", () => {
    assert.deepEqual([20, 10, 5, 2].map(maxOversPerBowler), [4, 2, 1, 1]);
  });

  it("phases: powerplay = first 30%, death = last 20%", () => {
    assert.deepEqual(Array.from({ length: 20 }, (_, i) => phaseOf(i, 20)).join(","), [...Array(6).fill("powerplay"), ...Array(10).fill("middle"), ...Array(4).fill("death")].join(","));
    assert.deepEqual([phaseOf(0, 2), phaseOf(1, 2)], ["powerplay", "death"]);
  });

  it("every completed over has exactly 6 legal balls; extras are re-bowled", () => {
    for (const st of matches) for (const inn of st.innings) {
      const perOver = new Map<number, BallEvent[]>();
      for (const b of inn.balls) perOver.set(b.over, [...(perOver.get(b.over) ?? []), b]);
      const overs = [...perOver.keys()].sort((a, b) => a - b);
      overs.forEach((o, idx) => {
        const legal = perOver.get(o)!.filter((b) => b.legal).length;
        if (idx < overs.length - 1) assert.equal(legal, 6);
        else assert.ok(legal <= 6 && legal >= (inn.done && inn.legal === inn.maxOvers * 6 ? 6 : 0));
        for (const b of perOver.get(o)!) assert.equal(b.legal, !(b.extras?.kind === "wd" || b.extras?.kind === "nb"));
      });
      assert.ok(inn.legal <= inn.maxOvers * 6);
    }
  });

  it("wides / no-balls cost one run plus anything scored, and a free hit follows every no-ball", () => {
    let nb = 0, wd = 0;
    for (const st of matches) for (const inn of st.innings) inn.balls.forEach((b, i) => {
      if (b.extras?.kind === "wd") { wd++; assert.ok(b.extras.runs === 1 || b.extras.runs === 5); assert.equal(b.runs, 0); assert.equal(b.wicket, null); }
      if (b.extras?.kind === "nb") { nb++; assert.equal(b.extras.runs, 1); if (inn.balls[i + 1]) assert.ok(inn.balls[i + 1].freeHit, "free hit after no-ball"); }
      if (b.freeHit || b.extras?.kind === "nb") assert.ok(!b.wicket || b.wicket.kind === "run_out", "only run out on free hit / no-ball");
      assert.equal(b.total, b.runs + (b.extras?.runs ?? 0));
    });
    assert.ok(nb > 0 && wd > 0);
  });

  it("no consecutive overs, quota respected, keeper never bowls", () => {
    for (const st of matches) for (const inn of st.innings) {
      const byOver = new Map<number, string>();
      for (const b of inn.balls) {
        if (byOver.has(b.over)) assert.equal(byOver.get(b.over), b.bowler, "one bowler per over");
        byOver.set(b.over, b.bowler);
      }
      for (const [o, bw] of byOver) if (byOver.has(o + 1)) assert.notEqual(byOver.get(o + 1), bw, "consecutive overs");
      const per = inn.superOver ? 1 : maxOversPerBowler(st.config.overs);
      for (const [id, balls] of Object.entries(inn.bowlerBalls)) assert.ok(balls <= per * 6, `${id} over quota`);
      assert.ok(!Object.keys(inn.bowlerBalls).includes(st.xi[inn.bowlingTeam].keeper));
    }
  });

  it("innings end at 10 wickets / overs done / target reached, and the chase stops on the winning run", () => {
    for (const st of matches) {
      for (const inn of st.innings) {
        assert.ok(inn.done);
        assert.ok(inn.wickets <= inn.maxWickets);
        const reached = inn.target !== null && inn.runs >= inn.target;
        assert.ok(inn.wickets === inn.maxWickets || inn.legal === inn.maxOvers * 6 || reached);
        if (inn.target !== null) {
          const before = inn.balls.slice(0, -1).reduce((s, b) => s + b.total, 0);
          assert.ok(before < inn.target, "kept batting after reaching the target");
        }
        const last = inn.balls[inn.balls.length - 1];
        assert.deepEqual(last.score, [inn.runs, inn.wickets]);
      }
      const r = st.result!;
      const [a, b] = st.innings;
      if (r.type === "runs") { assert.equal(r.winner, a.battingTeam); assert.equal(r.margin, a.runs - b.runs); }
      if (r.type === "wickets") { assert.equal(r.winner, b.battingTeam); assert.equal(r.margin, 10 - b.wickets); assert.ok(b.runs > a.runs); }
    }
  });

  it("ties go to a Super Over (1 over, 2 wickets, 3 batters, side batting second goes first)", () => {
    const tied = matches.filter((m) => m.result!.superOvers > 0);
    assert.ok(tied.length > 0, "expected at least one tie in 480 matches");
    for (const st of tied) {
      assert.equal(st.innings[0].runs, st.innings[1].runs);
      const so = st.innings.filter((i) => i.superOver > 0);
      assert.equal(so[0].battingTeam, st.innings[1].battingTeam);
      for (const i of so) { assert.equal(i.maxOvers, 1); assert.equal(i.maxWickets, 2); assert.equal(i.order.length, 3); }
      assert.equal(so.length, st.result!.superOvers * 2);
      assert.ok(["super_over", "boundary_count"].includes(st.result!.type));
    }
  });

  it("a second bouncer in an over is a no-ball", () => {
    let checked = 0;
    for (let s = 0; s < 200; s++) {
      const d = executeDelivery("bouncer", "middle", 1, "fast", 1, rngFromKey(`b${s}`));
      if (d.extra === "wd") continue;
      assert.equal(d.extra, "nb");
      checked++;
    }
    assert.ok(checked > 100);
  });

  it("stumpings only happen off spinners, and only the keeper stumps", () => {
    for (const st of matches) for (const inn of st.innings) for (const b of inn.balls) if (b.wicket?.kind === "stumped") {
      assert.ok(["off", "leg", "orthodox", "wrist"].includes(getPlayer(b.bowler)!.bowl));
      assert.equal(b.wicket.fielder, st.xi[inn.bowlingTeam].keeper);
    }
  });
});

/* ------------------------------ determinism ------------------------------ */

describe("determinism", () => {
  const cfg: MatchConfig = { roster: R, matchId: "det-1", seed: "seed-abc", overs: 5, difficulty: "NORMAL", home: "comets", away: "pearls", userTeam: "pearls" };

  it("AI matches replay identically from the seed", () => {
    const a = simulateMatch({ ...cfg }), b = simulateMatch({ ...cfg });
    assert.deepEqual(buildScorecard(a), buildScorecard(b));
    const other = simulateMatch({ ...cfg, seed: "other" });
    assert.notDeepEqual(other.innings[0].balls.map((x) => x.total), a.innings[0].balls.map((x) => x.total));
  });

  it("same seed + same inputs → identical state and scorecard (incl. after JSON round-trips)", () => {
    const played = playUserMatch(cfg);
    assert.equal(played.phase, "DONE");
    const replayed = replayMatch(cfg, played.actions);
    assert.deepEqual(replayed, played);
    const tripped = playUserMatch(cfg, true);
    assert.deepEqual(buildScorecard(tripped), buildScorecard(played));
  });

  it("survives Postgres JSONB key reordering between actions (scorecard identical)", () => {
    const sortKeys = (v: unknown): unknown => Array.isArray(v) ? v.map(sortKeys) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v as object).sort((x, y) => x.length - y.length || (x < y ? -1 : 1)).map((k) => [k, sortKeys((v as Record<string, unknown>)[k])])) : v;
    const played = playUserMatch(cfg);
    let st = createMatch(cfg);
    for (const a of played.actions) {
      const r = applyAction(sortKeys(st) as MatchState, a);
      assert.ok(r.ok);
      st = r.state;
    }
    assert.deepEqual(buildScorecard(st), buildScorecard(played));
  });

  it("the delivery shown before input is exactly the delivery bowled", () => {
    let st = createMatch({ ...cfg, matchId: "det-2", userTeam: "comets" });
    st = (applyAction(st, { type: "TOSS", call: "heads" }) as { state: MatchState }).state;
    if (st.pending?.kind === "DECIDE") st = (applyAction(st, { type: "DECIDE", choice: "bat" }) as { state: MatchState }).state;
    st = (applyAction(st, { type: "XI", players: suggestXI(R, "comets").players }) as { state: MatchState }).state;
    if (st.pending?.kind !== "BAT") st = (applyAction(st, { type: "SIM_INNINGS" }) as { state: MatchState }).state;
    for (let i = 0; i < 12 && st.pending?.kind === "BAT"; i++) {
      const shown = st.pending.delivery;
      const r = applyAction(st, { type: "BAT", input: { shot: "ground", direction: "straight", timing: 0 } });
      assert.ok(r.ok);
      const mine = r.events.find((e) => e.mode === "USER_BAT")!;
      assert.deepEqual(mine.delivery, shown);
      st = r.state;
    }
  });

  it("applyAction never mutates its input", () => {
    const st = createMatch({ ...cfg, matchId: "det-3" });
    const before = JSON.stringify(st);
    applyAction(st, { type: "TOSS", call: "tails" });
    assert.equal(JSON.stringify(st), before);
  });
});

/* ------------------------------ validation ------------------------------ */

describe("XI and input validation", () => {
  const team = "comets";
  const squad = getSquad(team);
  const good = suggestXI(R, team).players;

  it("accepts the AI's XI and rejects bad ones", () => {
    assert.equal(validateXI(R, team, good), null);
    assert.match(validateXI(R, team, good.slice(0, 10))!, /exactly 11/);
    assert.match(validateXI(R, team, [...good.slice(0, 10), good[0]])!, /twice/);
    assert.match(validateXI(R, team, [...good.slice(0, 10), getSquad("pearls")[0].id])!, /not in this squad/);
    const overseas = squad.filter((p) => p.overseas).map((p) => p.id);
    const fiveOs = [...overseas.slice(0, 5), ...squad.filter((p) => !p.overseas && p.role !== "BAT").map((p) => p.id)].slice(0, 11);
    assert.match(validateXI(R, team, fiveOs)!, /overseas/);
    const noWk = [...squad.filter((p) => p.role !== "WK" && !p.overseas), ...squad.filter((p) => p.role !== "WK" && p.overseas)].map((p) => p.id).slice(0, 11);
    assert.match(validateXI(R, team, noWk)!, /wicket-keeper/);
    const fewBowlers = [...squad.filter((p) => p.role === "BAT" || p.role === "WK").map((p) => p.id), ...squad.filter((p) => p.role === "BOWL" && !p.overseas).map((p) => p.id)].slice(0, 11);
    assert.ok(fewBowlers.filter((id) => ["BOWL", "AR"].includes(getPlayer(id)!.role)).length < 5);
    assert.match(validateXI(R, team, fewBowlers)!, /bowling options/);
    assert.match(validateXI(R, team, good, good.find((id) => getPlayer(id)!.role !== "WK"))!, /wicket-keeper/);
  });

  it("parses inputs strictly", () => {
    assert.deepEqual(parseBatInput({ shot: "loft", direction: "leg", timing: -999.4 }), { shot: "loft", direction: "leg", timing: -400 });
    assert.equal(parseBatInput({ shot: "loft", direction: "leg", timing: "5" }), null);
    assert.equal(parseBatInput({ shot: "slog", direction: "leg", timing: 5 }), null);
    assert.equal(parseBatInput({ shot: "loft", direction: "leg", timing: NaN }), null);
    assert.equal(parseBatInput({ shot: "loft", direction: "leg", timing: 5, extra: 1 }), null);
    assert.deepEqual(parseBowlInput({ delivery: "yorker", line: "wide-off", accuracy: 0.5 }), { delivery: "yorker", line: "wide-off", accuracy: 0.5 });
    assert.equal(parseBowlInput({ delivery: "yorker", line: "wide-off", accuracy: 1.2 }), null);
    assert.equal(parseBowlInput({ delivery: "beamer", line: "off", accuracy: 0.5 }), null);
    assert.equal(parseAction({ type: "HACK" }), null);
  });

  it("delivery options depend on the bowler type", () => {
    assert.ok(deliveryOptions("fast").includes("yorker"));
    assert.ok(!deliveryOptions("off").includes("wrong_un"));
    assert.ok(deliveryOptions("leg").includes("wrong_un") && deliveryOptions("wrist").includes("wrong_un"));
    assert.deepEqual(deliveryOptions("none"), []);
  });

  it("rejects out-of-turn, illegal bowler and unavailable delivery actions", () => {
    let st = createMatch({ roster: R, matchId: "v1", seed: "v", overs: 2, difficulty: "NORMAL", home: "comets", away: "nomads", userTeam: "comets" });
    assert.equal((applyAction(st, { type: "XI", players: good }) as { error: string }).error, "Not expecting xi now");
    st = (applyAction(st, { type: "TOSS", call: "heads" }) as { state: MatchState }).state;
    if (st.pending?.kind === "DECIDE") st = (applyAction(st, { type: "DECIDE", choice: "bowl" }) as { state: MatchState }).state;
    assert.ok(!applyAction(st, { type: "XI", players: good.slice(0, 10) }).ok);
    st = (applyAction(st, { type: "XI", players: good }) as { state: MatchState }).state;
    if (st.innings[0].battingTeam === "comets") st = (applyAction(st, { type: "SIM_INNINGS" }) as { state: MatchState }).state;
    assert.equal(st.pending?.kind, "BOWLER");
    const keeper = st.xi.comets.keeper;
    assert.ok(!applyAction(st, { type: "BOWLER", playerId: keeper }).ok, "keeper can't bowl");
    const pacer = (st.pending as { eligible: string[] }).eligible.find((id) => getPlayer(id)!.bowl === "fast")!;
    st = (applyAction(st, { type: "BOWLER", playerId: pacer }) as { state: MatchState }).state;
    assert.ok(!applyAction(st, { type: "BOWL", input: { delivery: "wrong_un", line: "off", accuracy: 1 } }).ok);
    // Bowl out the over, then the same bowler is not eligible for the next one.
    while (st.pending?.kind === "BOWL") st = (applyAction(st, { type: "BOWL", input: { delivery: "good_length", line: "off", accuracy: 0.9 } }) as { state: MatchState }).state;
    if (st.pending?.kind === "BOWLER") {
      assert.ok(!st.pending.eligible.includes(pacer));
      assert.ok(!applyAction(st, { type: "BOWLER", playerId: pacer }).ok);
    }
  });
});

/* ------------------------------ user models ------------------------------ */

describe("user batting is skill-based but bounded", () => {
  function innings(bot: (d: Delivery, i: number) => unknown, n: number, engine = 2) {
    let runs = 0, balls = 0, outs = 0, k = 0;
    for (let m = 0; m < n; m++) {
      let st = createMatch({ roster: R, engine, matchId: `ub${m}`, seed: "ub", overs: 10, difficulty: "NORMAL", home: "rhinos", away: TEAM_IDS.filter((t) => t !== "rhinos")[m % 9], userTeam: "rhinos" });
      const step = (a: MatchAction) => { const r = applyAction(st, a); assert.ok(r.ok, (r as { error?: string }).error); st = (r as { state: MatchState }).state; return r as { events: BallEvent[] }; };
      step({ type: "TOSS", call: "heads" });
      if (st.pending?.kind === "DECIDE") step({ type: "DECIDE", choice: "bat" });
      step({ type: "XI", players: suggestXI(R, "rhinos").players });
      if (st.pending?.kind !== "BAT") step({ type: "SIM_INNINGS" });
      while (st.pending?.kind === "BAT") for (const e of step({ type: "BAT", input: bot(st.pending.delivery, k++) as never }).events) {
        if (e.mode !== "USER_BAT" || e.extras?.kind === "wd") continue;
        runs += e.runs; balls++; if (e.wicket) outs++;
      }
    }
    return { sr: (100 * runs) / balls, ballsPerWicket: balls / Math.max(1, outs) };
  }
  const perfect = (d: Delivery) => ({ ...batBot(d, 0), timing: 0 });
  const random = (_d: Delivery, i: number) => ({ shot: (["defend", "ground", "loft"] as const)[i % 3], direction: (["off", "straight", "leg"] as const)[(i * 7) % 3], timing: ((i * 97) % 500) - 250 });

  it("perfect timing + sensible shots is rewarding but still loses wickets (engine v1 model, kept for old seasons)", () => {
    const r = innings(perfect, 12, 1);
    assert.ok(r.sr > 140 && r.sr < 300, `SR ${r.sr}`);
    assert.ok(r.ballsPerWicket < 80, `balls/wkt ${r.ballsPerWicket}`);
  });
  it("v2: perfect timing + sensible shots is rewarding and rarely out", () => {
    const r = innings(perfect, 12);
    assert.ok(r.sr > 140 && r.sr < 320, `SR ${r.sr}`);
    assert.ok(r.ballsPerWicket >= 25, `balls/wkt ${r.ballsPerWicket}`);
  });
  it("random inputs score far less", () => {
    const good = innings(perfect, 8), bad = innings(random, 8);
    assert.ok(bad.sr < good.sr * 0.6, `${bad.sr} vs ${good.sr}`);
    assert.ok(bad.ballsPerWicket < good.ballsPerWicket);
  });
});

/* ------------------------------ calibration ------------------------------ */

describe("calibration (2,000 AI matches per format)", () => {
  const ranges: Record<Overs, { median: [number, number]; p10: number; p90: number; wkts: [number, number] }> = {
    20: { median: [155, 180], p10: 110, p90: 225, wkts: [5.5, 8] },
    10: { median: [88, 115], p10: 60, p90: 140, wkts: [3, 6] },
    5: { median: [45, 66], p10: 28, p90: 85, wkts: [1.5, 3.5] },
    2: { median: [18, 32], p10: 8, p90: 42, wkts: [0.6, 1.8] },
  };
  for (const overs of (process.env.NPL_SKIP_CALIB ? [] : [20, 10, 5, 2]) as Overs[]) {
    it(`${overs}-over first-innings totals are realistic`, () => {
      const totals: number[] = [], wkts: number[] = [];
      for (let i = 0; i < 2000; i++) {
        const st = sim(i, overs, "calibration");
        totals.push(st.innings[0].runs);
        wkts.push(st.innings[0].wickets);
      }
      totals.sort((a, b) => a - b);
      const q = (p: number) => totals[Math.floor(p * (totals.length - 1))];
      const avgW = wkts.reduce((s, v) => s + v, 0) / wkts.length;
      const rg = ranges[overs];
      console.log(`  [calibration] ${overs} ov: median ${q(0.5)}, p10 ${q(0.1)}, p90 ${q(0.9)}, min ${totals[0]}, max ${totals[totals.length - 1]}, avg wkts ${avgW.toFixed(2)}`);
      assert.ok(q(0.5) >= rg.median[0] && q(0.5) <= rg.median[1], `median ${q(0.5)}`);
      assert.ok(q(0.1) >= rg.p10 && q(0.9) <= rg.p90, `p10 ${q(0.1)} p90 ${q(0.9)}`);
      assert.ok(avgW >= rg.wkts[0] && avgW <= rg.wkts[1], `wkts ${avgW}`);
    });
  }
});
