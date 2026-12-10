import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import {
  birthDate, colourBoxes, colourDistance, handFromText, infobox, initialsMatch, nameKey, namedColours, nationFromCell, navboxColours, normColour,
  parseBowlingStyle, parseSquadTable, plainText, roleFromText, sportsTableShortCodes, splitTop,
} from "../scripts/lib/ipl-wiki";

// Hand-written wikitext in the shape of the "20xx <team> season" articles (no real article text).
const SEASON = `Intro.
== Squad ==
* Players with international caps are listed in '''bold'''.
{| class="wikitable"
|+ Squad<ref name="x">{{Cite web |title=a |url=https://example.org}}</ref>
! {{Abbr|S/N|Shirt no.}} || Name || Nationality || Birth date || Batting style || Bowling style || Salary || Notes
|-
| 2 || '''[[Alpha Bravo (cricketer)|Alpha Bravo]]''' || {{cr|AUS}} || {{Birth date and age2|2026|3|28|1995|11|8|df=y}} || Right-handed || Right-arm [[Off spin|off break]] || {{INRConvert|1.5|c}} || Overseas
|-
| 7 || [[Charlie Delta]] || {{cr|IND}} || {{Birth date and age2|df=yes|2026|3|22|2001|9|05}} || Left-handed || {{N/A}} || {{INRConvert|30|l}} || [[Captain (cricket)|Captain]]
|-
| 9 || Echo Foxtrot || {{cr|SA}} || {{Birth date and age2|2026|3|28|2000|1|2|df=y}} || Right-handed || Left-arm [[Slow left-arm orthodox|slow orthodox]] || x || Overseas; replacement{{efn|name=a|[[Golf Hotel]] withdrew.<ref>{{Cite web |title=b}}</ref>}}
|-
| 1 || [[Golf Hotel]] {{dagger}} || {{cr|WIN}} || {{Birth date and age2|2026|3|28|1993|4|25|df=y}} || Left-handed || Right-arm [[Fast bowling|fast-medium]] || x || Overseas; withdrawn{{efn|name=b|text}}
|}
== Support staff ==`;

describe("IPL dataset wikitext parsers", () => {
  it("splits only at top level", () => {
    assert.deepEqual(splitTop("a || {{t|x||y}} || [[l|m]]", "||").map((s) => s.trim()), ["a", "{{t|x||y}}", "[[l|m]]"]);
  });

  it("parses a squad table incl. unlinked names, withdrawn and overseas notes", () => {
    const { rows } = parseSquadTable(SEASON);
    assert.equal(rows.length, 4);
    assert.deepEqual(rows.map((r) => [r.label, r.target, r.withdrawn, r.overseas, r.captain, r.replacement]), [
      ["Alpha Bravo", "Alpha Bravo (cricketer)", false, true, false, false],
      ["Charlie Delta", "Charlie Delta", false, false, true, false],
      ["Echo Foxtrot", "", false, true, false, true],
      ["Golf Hotel", "Golf Hotel", true, true, false, false],
    ]);
    assert.equal(rows[0].capped, true);
    assert.equal(nationFromCell(rows[0].nationCell), "AUS");
    assert.equal(nationFromCell(rows[2].nationCell), "RSA");
    assert.equal(nationFromCell(rows[3].nationCell), "WI");
    assert.equal(birthDate(rows[0].birthCell), "1995-11-08");
    assert.equal(birthDate(rows[1].birthCell), "2001-09-05"); // df=yes first
    assert.equal(handFromText(rows[1].battingCell), "L");
    assert.throws(() => parseSquadTable("no squad here"));
  });

  it("maps written bowling styles to engine types and arms", () => {
    const t = (s: string) => { const b = parseBowlingStyle(s); return `${b.type}/${b.arm}/${b.none}`; };
    assert.equal(t("Right-arm [[Off spin|off break]]"), "off/R/false");
    assert.equal(t("Right-arm [[leg spin]]"), "leg/R/false");
    assert.equal(t("Right-arm legbreak googly"), "leg/R/false");
    assert.equal(t("Left-arm [[Slow left-arm orthodox|slow orthodox]]"), "orthodox/L/false");
    assert.equal(t("Slow left-arm orthodox"), "orthodox/L/false");
    assert.equal(t("Left-arm [[Left-arm unorthodox spin|wrist-spin]]"), "wrist/L/false");
    assert.equal(t("Left-arm leg break"), "wrist/L/false");
    assert.equal(t("Right-arm [[Fast bowling|fast-medium]]"), "fast/R/false");
    assert.equal(t("Right arm fast"), "fast/R/false");
    assert.equal(t("Right-arm medium-fast"), "medium/R/false");
    assert.equal(t("Left-arm medium"), "medium/L/false");
    assert.equal(t("{{N/A}}"), "null/null/true");
    assert.equal(t(""), "null/null/true");
    assert.equal(t("Right-arm off break<br>Right-arm leg break"), "off/R/false"); // first listed style only
  });

  it("reads infobox parameters and roles", () => {
    const art = `{{Short description|x}}\n{{Infobox cricketer\n| name = A B\n| batting = Right-handed\n| bowling = Right-arm [[medium pace|medium]]\n| role = [[Wicket-keeper]]-[[Batter (cricket)|batter]]\n| birth_date = {{Birth date and age|1990|5|3|df=yes}}\n| country = India\n}}\nText.`;
    const ib = infobox(art, /cricketer/)!;
    assert.equal(handFromText(ib.batting), "R");
    assert.equal(parseBowlingStyle(ib.bowling).type, "medium");
    assert.equal(roleFromText(ib.role), "WK");
    assert.equal(birthDate(ib.birth_date), "1990-05-03");
    assert.equal(plainText(ib.country), "India");
    assert.equal(roleFromText("[[All-rounder]]"), "AR");
    assert.equal(roleFromText("Bowler"), "BOWL");
    assert.equal(roleFromText("Top-order batter"), "BAT");
    assert.equal(roleFromText("Batsman, Occasionally Wicket Keeper"), "BAT");
    assert.equal(roleFromText("Occasionally Wicket-keeper-batter / All-rounder"), "AR");
    assert.equal(infobox("no infobox", /cricketer/), null);
  });

  it("rejects implausible birth-date templates", () => {
    assert.equal(birthDate("{{Birth date and age2|2026|3|28|1995|13|8}}"), null);
    assert.equal(birthDate("plain text"), null);
  });

  it("extracts team colours, short codes and normalises colour values", () => {
    assert.deepEqual(colourBoxes("Red & black {{color box|#FF0000}} {{color box|#0c0c38ff}}"), ["#FF0000", "#0C0C38"]);
    assert.deepEqual(namedColours("Blue, Red & Sky Blue\n[[File:X colours.svg|20px]]"), ["#0000FF", "#FF0000", "#87CEEB"]);
    assert.deepEqual(navboxColours("{{Navbox\n| basestyle = background:#0044AA; color:gold;\n| groupstyle = background:#F3C226; color:#381D5C\n}}"), { background: "#0044AA", text: "#FFD700", group: "#F3C226" });
    assert.equal(normColour("#abc"), "#AABBCC");
    assert.equal(normColour("notacolour"), null);
    assert.ok(colourDistance("#0000CD", "#0000FF") < 80);
    const codes = sportsTableShortCodes("|name_CSK=[[Chennai Super Kings]] |name_RR=[[Rajasthan Royals]] '''(3rd)'''");
    assert.equal(codes.get("Chennai Super Kings"), "CSK");
    assert.equal(codes.get("Rajasthan Royals"), "RR");
  });

  it("matches Cricsheet initials+surname names conservatively", () => {
    assert.equal(nameKey("  É.  O'Neil-Smith "), "e oneil smith");
    assert.equal(initialsMatch("SU Parakh", "Sahil Parakh"), true);
    assert.equal(initialsMatch("R Smaran", "Smaran Ravichandran"), true);
    assert.equal(initialsMatch("T Vijay", "Tripurana Vijay"), true);
    assert.equal(initialsMatch("A Sharma", "Rahul Sharma"), false);
    assert.equal(initialsMatch("A Kumar", "Kumar"), false);
  });
});
