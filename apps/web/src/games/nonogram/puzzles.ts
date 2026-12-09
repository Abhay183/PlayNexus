/**
 * Pixel Logic puzzle set – original pixel-art icons drawn for this game.
 *
 * Each puzzle is a grid of characters: "." is an empty cell, any other letter is a
 * filled cell whose colour (used only for the reveal) comes from COLORS.
 * Every puzzle in this file is verified (scratchpad test `nonogram-verify.ts`) to be
 * uniquely solvable by line logic alone – no guessing is ever required.
 */
import type { Difficulty } from "../types";

export const COLORS: Record<string, string> = {
  R: "#FF4D6D", // red
  r: "#B8324F", // dark red
  O: "#FF9F43", // orange
  Y: "#FFD447", // yellow
  G: "#22C98A", // green
  g: "#138A5C", // dark green
  B: "#3D8BFF", // blue
  b: "#2350B8", // dark blue
  C: "#00D4FF", // cyan
  P: "#805CFF", // violet
  p: "#FF7AC6", // pink
  N: "#A8693F", // brown
  W: "#F2F4FA", // white
  S: "#A3ABC4", // silver
  K: "#3A4160", // charcoal
};

export interface PuzzleDef {
  name: string;
  rows: string[];
}

export const PUZZLES: Record<Difficulty, PuzzleDef[]> = {
  EASY: [
    { name: "Heart", rows: [".R.R.", "RRRRR", "RRRRR", ".RRR.", "..R.."] },
    { name: "House", rows: ["..R..", ".RRR.", "RRRRR", ".YNY.", ".YNY."] },
    { name: "Pine Tree", rows: ["..G..", ".GGG.", "GGGGG", "..N..", ".NNN."] },
    { name: "Mug", rows: ["S.S..", "CCCC.", "CCC.C", "CCCC.", "CCC.."] },
    { name: "Smiley", rows: [".YYY.", "Y.Y.Y", "YYYYY", "Y...Y", ".YYY."] },
    { name: "Mushroom", rows: [".RRR.", "RWRWR", "RRRRR", ".WWW.", ".WWW."] },
    { name: "Sailboat", rows: ["..W..", "..WW.", ".WWWW", "NNNNN", ".NNN."] },
    { name: "Music Note", rows: ["..PP.", "..P.P", "..P..", "PPP..", "PPP.."] },
    { name: "Bell", rows: ["..Y..", ".YYY.", ".YYY.", "YYYYY", "..O.."] },
    { name: "Cherries", rows: ["...GG", "..G.G", ".G..G", "RR.RR", "RR.RR"] },
    { name: "Ghost", rows: [".SSS.", "S.S.S", "SSSSS", "SSSSS", "S.S.S"] },
    { name: "Star", rows: ["..Y..", "YYYYY", ".YYY.", ".Y.Y.", "Y...Y"] },
    { name: "Crown", rows: ["Y.Y.Y", "YYYYY", "YRYBY", "YYYYY", "....."] },
    { name: "Umbrella", rows: [".BBB.", "BBBBB", "..N..", "..N..", ".NN.."] },
    { name: "Moon", rows: [".YYY.", "YY...", "YY...", "YY...", ".YYY."] },
    { name: "Cat", rows: ["P...P", "PPPPP", "P.P.P", "PPPPP", ".PPP."] },
  ],
  NORMAL: [
    {
      name: "Rocket",
      rows: [
        "....RR....",
        "...WWWW...",
        "...WBBW...",
        "...WBBW...",
        "...WWWW...",
        "...WWWW...",
        "..RWWWWR..",
        ".RRWWWWRR.",
        ".RR.OO.RR.",
        "....OO....",
      ],
    },
    {
      name: "Cat",
      rows: [
        ".S......S.",
        ".SS....SS.",
        ".SSSSSSSS.",
        "SSSSSSSSSS",
        "SS.SSSS.SS",
        "SSSSSSSSSS",
        "SSSSppSSSS",
        ".SSSSSSSS.",
        "..SSSSSS..",
        "..........",
      ],
    },
    {
      name: "Anchor",
      rows: [
        "....BB....",
        "...B..B...",
        "....BB....",
        "..BBBBBB..",
        "....BB....",
        "....BB....",
        "BB..BB..BB",
        "BB..BB..BB",
        ".BBBBBBBB.",
        "..BBBBBB..",
      ],
    },
    {
      name: "Umbrella",
      rows: [
        "....P.....",
        "..PPPPP...",
        ".PPPPPPP..",
        "PPPPPPPPP.",
        "P.P.N.P.P.",
        "....N.....",
        "....N.....",
        "....N.....",
        "..N.N.....",
        "...N......",
      ],
    },
    {
      name: "Fish",
      rows: [
        ".C........",
        "C.C.......",
        "...OOOO...",
        ".OOOOOOO.O",
        "OO.OOOOOOO",
        "OOOOOOOOOO",
        ".OOOOOOO.O",
        "...OOOO...",
        "......G...",
        ".....GG...",
      ],
    },
    {
      name: "Key",
      rows: [
        "..........",
        "..........",
        "..........",
        ".YYY......",
        "YYYYY.....",
        "YY.YYYYYYY",
        "YYYYY..Y.Y",
        ".YYY...Y.Y",
        "..........",
        "..........",
      ],
    },
    {
      name: "Trophy",
      rows: [
        "YYYYYYYYYY",
        "Y.YYYYYY.Y",
        "Y.YYYYYY.Y",
        ".YYYYYYYY.",
        "..YYYYYY..",
        "....YY....",
        "....YY....",
        "...YYYY...",
        "..NNNNNN..",
        "..NNNNNN..",
      ],
    },
    {
      name: "Tree",
      rows: [
        "...GGGG...",
        "..GGGGGG..",
        ".GGGGGGGG.",
        "GGGGGGGGGG",
        "GGGGGGGGGG",
        ".GGGGGGGG.",
        "..GGNNGG..",
        "....NN....",
        "....NN....",
        "..NNNNNN..",
      ],
    },
    {
      name: "Heart",
      rows: [
        "..........",
        ".RR....RR.",
        "RRRR..RRRR",
        "RRRRRRRRRR",
        "RRRRRRRRRR",
        ".RRRRRRRR.",
        "..RRRRRR..",
        "...RRRR...",
        "....RR....",
        "..........",
      ],
    },
    {
      name: "House",
      rows: [
        "....RR....",
        "...RRRR.N.",
        "..RRRRRRN.",
        ".RRRRRRRR.",
        "RRRRRRRRRR",
        ".YYYYYYYY.",
        ".Y.YYNNYY.",
        ".Y.YYNNYY.",
        ".YYYYNNYY.",
        ".YYYYNNYY.",
      ],
    },
    {
      name: "Music",
      rows: [
        "...PPPPPP.",
        "...PPPPPP.",
        "...P....P.",
        "...P....P.",
        "...P....P.",
        "...P....P.",
        ".PPP..PPP.",
        "PPPP.PPPP.",
        "PPPP.PPPP.",
        ".PP...PP..",
      ],
    },
    {
      name: "Sailboat",
      rows: [
        ".....N....",
        "....WN....",
        "...WWN....",
        "..WWWNW...",
        ".WWWWNWW..",
        "WWWWWNWWW.",
        ".....N....",
        "NNNNNNNNNN",
        ".NNNNNNNN.",
        "BB.BB.BB.B",
      ],
    },
    {
      name: "Mushroom",
      rows: [
        "...RRRR...",
        ".RRRRRRRR.",
        "RRRRRRRRRR",
        "RRRRRRRRRR",
        ".RRRRRRRR.",
        "...WWWW...",
        "...WWWW...",
        "...WWWW...",
        "..WWWWWW..",
        "..........",
      ],
    },
    {
      name: "Star",
      rows: [
        "....YY....",
        "....YY....",
        "...YYYY...",
        "YYYYYYYYYY",
        ".YYYYYYYY.",
        "..YYYYYY..",
        "..YYYYYY..",
        ".YYY..YYY.",
        ".YY....YY.",
        "YY......YY",
      ],
    },
    {
      name: "Cactus",
      rows: [
        "....GG....",
        "...GGGG...",
        "...GGGG.G.",
        ".G.GGGG.G.",
        ".G.GGGGGG.",
        ".GGGGGG...",
        "...GGGG...",
        "...GGGG...",
        ".NNNNNNNN.",
        "..NNNNNN..",
      ],
    },
  ],
  HARD: [
    {
      name: "Rocket",
      rows: [
        ".......R.......",
        "......RRR......",
        ".....WWWWW.....",
        ".....WWWWW.....",
        ".....WBBBW.....",
        ".....WBBBW.....",
        ".....WWWWW.....",
        ".....WWWWW.....",
        "....RWWWWWR....",
        "...RRWWWWWRR...",
        "..RRRWWWWWRRR..",
        "..RR.WWWWW.RR..",
        "......OOO......",
        ".....OOYOO.....",
        "......OYO......",
      ],
    },
    {
      name: "Owl",
      rows: [
        "..NN.......NN..",
        "..NNN.....NNN..",
        "..NNNNNNNNNNN..",
        ".NNNNNNNNNNNNN.",
        ".NWWWNNNNNWWWN.",
        ".NW.WNNNNNW.WN.",
        ".NWWWNNYNNWWWN.",
        ".NNNNNYYYNNNNN.",
        ".NNNNNNYNNNNNN.",
        ".NNN.NNNNN.NNN.",
        ".NNN.NNNNN.NNN.",
        "..NN.NNNNN.NN..",
        "...NNNNNNNNN...",
        ".....YY.YY.....",
        "SSSSSSSSSSSSSSS",
      ],
    },
    {
      name: "Lighthouse",
      rows: [
        "Y.....YYY.....Y",
        ".....KKKKK.....",
        "......YYY......",
        ".....RRRRR.....",
        "......WWW......",
        "......RRR......",
        ".....WWWWW.....",
        ".....RRRRR.....",
        ".....WWWWW.....",
        "....RRRRRRR....",
        "....WWWWWWW....",
        "...NNNNNNNNN...",
        "..NNNNNNNNNNN..",
        "BB.BBB.BBB.BBB.",
        "BBBBBBBBBBBBBBB",
      ],
    },
    {
      name: "Butterfly",
      rows: [
        ".....NN.NN.....",
        "......N.N......",
        ".PPP...N...PPP.",
        "PPPPP..N..PPPPP",
        "PPYPPP.N.PPPYPP",
        "PYYYPPPNPPPYYYP",
        "PPYPPPPNPPPPYPP",
        ".PPPPPPNPPPPPP.",
        "...PPPPNPPPP...",
        "..ppppPNPpppp..",
        ".pppppPNPppppp.",
        ".ppCppPNPppCpp.",
        ".pppp..N..pppp.",
        "..pp...N...pp..",
        "...............",
      ],
    },
    {
      name: "Teapot",
      rows: [
        ".......S.......",
        ".....SSSSS.....",
        "....CCCCCCC....",
        "...CCCCCCCCC...",
        ".CCCCCCCCCCC..C",
        "C..CCCCCCCCC.CC",
        "C..CCCCCCCCCCC.",
        "C..CCCCCCCCCC..",
        ".CCCCCCCCCCC...",
        "...CCCCCCCCC...",
        "....CCCCCCC....",
        ".....CCCCC.....",
        "...............",
        "..SSSSSSSSSSS..",
        "....SSSSSSS....",
      ],
    },
    {
      name: "Penguin",
      rows: [
        ".....KKKKK.....",
        "....KKKKKKK....",
        "...KK.KKK.KK...",
        "...KKKKOKKKK...",
        "...KKKWWWKKK...",
        "..KKKWWWWWKKK..",
        ".KKKWWWWWWWKKK.",
        "KKKKWWWWWWWKKKK",
        "K.KKWWWWWWWKK.K",
        "..KKWWWWWWWKK..",
        "..KKWWWWWWWKK..",
        "...KKWWWWWKK...",
        "....KKKKKKK....",
        "....OO...OO....",
        "...OOO...OOO...",
      ],
    },
    {
      name: "Hot Air Balloon",
      rows: [
        ".....RRRRR.....",
        "...RRYYRYYRR...",
        "..RRYYRRRYYRR..",
        ".RRYYRRRRRYYRR.",
        ".RRYYRRRRRYYRR.",
        "RRYYRRRRRRRYYRR",
        "RRYYRRRRRRRYYRR",
        ".RRYYRRRRRYYRR.",
        "..RRYYRRRYYRR..",
        "...RRYYRYYRR...",
        "....S.....S....",
        ".....S...S.....",
        ".....NNNNN.....",
        ".....NNNNN.....",
        "...............",
      ],
    },
    {
      name: "Cat",
      rows: [
        "SS...........SS",
        ".SS.........SS.",
        ".SSS.......SSS.",
        ".SSSSSSSSSSSSS.",
        "SSSSSSSSSSSSSSS",
        "SSSS.SSSSS.SSSS",
        "SSS...SSS...SSS",
        "SSSS.SSSSS.SSSS",
        "SSSSSSSSSSSSSSS",
        "SSSSSSSpSSSSSSS",
        ".SSSSS.S.SSSSS.",
        ".SSSSSS.SSSSSS.",
        "...SSSSSSSSS...",
        "....SSSSSSS....",
        "...............",
      ],
    },
    {
      name: "Castle",
      rows: [
        ".......RRR.....",
        ".......RR......",
        ".......S.......",
        "S.S.S.SSS.S.S.S",
        "SSSSS.SSS.SSSSS",
        "SSSSSSSSSSSSSSS",
        "SS.SSSSSSSSS.SS",
        "SS.SSSS.SSSS.SS",
        "SSSSSSS.SSSSSSS",
        "SSSSSS...SSSSSS",
        "SSSSS.....SSSSS",
        "SSSSS.....SSSSS",
        "SSSSS.....SSSSS",
        "BBBBBBBBBBBBBBB",
        ".BBB.BBBBB.BBB.",
      ],
    },
  ],
};

/** Run-length clues for a line of booleans ([] means an empty line, shown as "0"). */
export function lineClue(line: boolean[]): number[] {
  const out: number[] = [];
  let run = 0;
  for (const v of line) {
    if (v) run++;
    else if (run) { out.push(run); run = 0; }
  }
  if (run) out.push(run);
  return out;
}

export interface Puzzle {
  name: string;
  size: number;
  solution: boolean[]; // row-major
  colors: string[]; // reveal colour per cell ("" for empty)
  rowClues: number[][];
  colClues: number[][];
}

export function buildPuzzle(def: PuzzleDef): Puzzle {
  const size = def.rows.length;
  const solution: boolean[] = [];
  const colors: string[] = [];
  for (const row of def.rows) {
    for (const ch of row) {
      const filled = ch !== ".";
      solution.push(filled);
      colors.push(filled ? COLORS[ch] ?? COLORS.W : "");
    }
  }
  const rowClues: number[][] = [];
  const colClues: number[][] = [];
  for (let i = 0; i < size; i++) {
    rowClues.push(lineClue(solution.slice(i * size, i * size + size)));
    colClues.push(lineClue(Array.from({ length: size }, (_, r) => solution[r * size + i])));
  }
  return { name: def.name, size, solution, colors, rowClues, colClues };
}
