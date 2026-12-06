import { describe, it, expect } from "vitest";
import { buildManualBoxScore, cleanStat, manualLineProblems, splitIntoQuarters, isManualEvent, type ManualLine } from "../manualBoxScore";
import { computeBoxScore } from "../boxScore";
import { computeScoreByPeriod } from "../scoreByPeriod";

let n = 0;
const uuid = () => `u${++n}`;
const blank = { m2: 0, a2: 0, m3: 0, a3: 0, mf: 0, af: 0, oreb: 0, dreb: 0, ast: 0, stl: 0, blk: 0, tov: 0, pf: 0 };
const line = (playerId: string, teamId: string, s: Partial<ManualLine>): ManualLine => ({ playerId, teamId, ...blank, ...s });
const settings = { personal_fouls_to_foul_out: 5, technicals_to_ejection: 2, technical_counts_toward_personal_fouls: true };

describe("cleanStat", () => {
  it("keeps whole positive numbers, zeroes junk, caps typos", () => {
    expect(cleanStat("7")).toBe(7);
    expect(cleanStat(2.8)).toBe(2);
    for (const bad of ["", "x", -1, null, undefined]) expect(cleanStat(bad)).toBe(0);
    expect(cleanStat(500)).toBe(99);
  });
});

describe("manualLineProblems", () => {
  it("flags made > attempted, but blank attempts are fine", () => {
    expect(manualLineProblems(line("p", "A", { m2: 3, a2: 2 }))).toHaveLength(1);
    expect(manualLineProblems(line("p", "A", { m2: 3 }))).toHaveLength(0);
  });
});

describe("buildManualBoxScore", () => {
  it("produces a box score equal to what was typed", () => {
    const lines = [
      line("p1", "A", { m2: 4, a2: 9, m3: 2, a3: 5, mf: 3, af: 4, oreb: 1, dreb: 5, ast: 3, stl: 2, blk: 1, tov: 2, pf: 3 }),
      line("p2", "B", { m2: 5 }), // attempts left blank = same as made
      line("p3", "B", {}), // empty line makes no events
    ];
    const r = buildManualBoxScore({ gameId: "g", deviceId: "d", startSequence: 1, lines, newUuid: uuid });
    if (!("events" in r)) throw new Error("expected events");
    expect(r.events.every(isManualEvent)).toBe(true);
    expect(r.events.map((e) => e.sequence)).toEqual(r.events.map((_, i) => i + 1));
    const box = computeBoxScore({ events: r.events, rosterByTeam: { A: ["p1"], B: ["p2", "p3"] }, onCourtByTeam: {}, settings });
    const p1 = box.players.p1;
    expect([p1.points, p1.twoPointMade, p1.twoPointAttempted, p1.threePointMade, p1.threePointAttempted, p1.ftMade, p1.ftAttempted]).toEqual([17, 4, 9, 2, 5, 3, 4]);
    expect([p1.reboundsOffensive, p1.reboundsDefensive, p1.assists, p1.steals, p1.blocks, p1.turnovers, p1.personalFouls]).toEqual([1, 5, 3, 2, 1, 2, 3]);
    expect([box.players.p2.points, box.players.p2.twoPointAttempted]).toEqual([10, 5]);
    expect(box.teams.A.score).toBe(17);
    expect(box.teams.B.score).toBe(10);
  });

  it("spreads baskets so the score by quarter matches the sheet", () => {
    const lines = [line("p1", "A", { m2: 6, m3: 2, mf: 4 }), line("p2", "B", { m2: 3 })];
    const r = buildManualBoxScore({ gameId: "g", deviceId: "d", startSequence: 1, lines, newUuid: uuid, quarterScores: { A: [5, 6, 7, 4], B: [2, 0, 4, 0] } });
    if (!("events" in r)) throw new Error("expected events");
    const byQ = computeScoreByPeriod(r.events, "A", "B");
    expect(byQ).toEqual([
      { period: 1, homePoints: 5, awayPoints: 2 },
      { period: 2, homePoints: 6, awayPoints: 0 },
      { period: 3, homePoints: 7, awayPoints: 4 },
      { period: 4, homePoints: 4, awayPoints: 0 },
    ]);
  });

  it("refuses quarter scores that don't add up", () => {
    const r = buildManualBoxScore({ gameId: "g", deviceId: "d", startSequence: 1, lines: [line("p1", "A", { m2: 2 })], newUuid: uuid, quarterScores: { A: [3, 0, 0, 0] } });
    expect(r).toEqual({ error: "quarters", teamId: "A" });
  });
});

describe("splitIntoQuarters", () => {
  it("returns null when the plays can't fill the quarters exactly", () => {
    expect(splitIntoQuarters([3, 3], [2, 4])).toBeNull();
    expect(splitIntoQuarters([3, 2, 1], [3, 3])).not.toBeNull();
  });
});

import { hasTrackedStats, isTypedByHand } from "../manualBoxScore";
describe("hasTrackedStats", () => {
  it("ignores bookkeeping like ending the game, but not real stats", () => {
    expect(hasTrackedStats([{ event_type: "game_finalized", payload: {} }])).toBe(false);
    expect(hasTrackedStats([{ event_type: "shot_made", payload: { points: 2 } }])).toBe(true);
    expect(hasTrackedStats([{ event_type: "shot_made", payload: { points: 2, source: "manual_box_score" } }])).toBe(false);
    expect(isTypedByHand([{ event_type: "game_finalized", payload: {} }, { event_type: "assist", payload: { source: "manual_box_score" } }])).toBe(true);
  });
});
