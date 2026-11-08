import { describe, it, expect } from "vitest";
import { buildMissCorrections, cleanCount, isCorrectionEvent, MAX_MISSES_PER_KIND } from "../corrections";
import { computeLiveGameState } from "../gameState";
import { DEFAULT_LEAGUE_SETTINGS } from "../../types/settings";
import type { GameEvent } from "../../types/entities";

let n = 0;
const uuid = () => `u${++n}`;

function make(entry: Partial<Parameters<typeof buildMissCorrections>[0]["entries"][number]> = {}) {
  return buildMissCorrections({
    gameId: "g",
    deviceId: "dev",
    startSequence: 100,
    period: 4,
    newUuid: uuid,
    entries: [{ playerId: "p1", teamId: "A", twoPointMisses: 0, threePointMisses: 0, freeThrowMisses: 0, ...entry }],
  });
}

describe("cleanCount", () => {
  it("accepts whole positive numbers and treats everything else as zero", () => {
    expect(cleanCount(3)).toBe(3);
    expect(cleanCount("4")).toBe(4);
    expect(cleanCount(2.9)).toBe(2);
    for (const bad of ["", "abc", -2, 0, null, undefined, NaN]) expect(cleanCount(bad)).toBe(0);
  });
  it("caps a typo", () => {
    expect(cleanCount(500)).toBe(MAX_MISSES_PER_KIND);
  });
});

describe("buildMissCorrections", () => {
  it("makes one event per miss, with the right type and value", () => {
    const events = make({ twoPointMisses: 2, threePointMisses: 1, freeThrowMisses: 1 });
    expect(events.map((e) => [e.event_type, e.payload.points])).toEqual([
      ["shot_missed", 2],
      ["shot_missed", 2],
      ["shot_missed", 3],
      ["free_throw_missed", undefined],
    ]);
    expect(events.every((e) => e.player_id === "p1" && e.team_id === "A" && e.period === 4 && e.clock_ms === null)).toBe(true);
  });

  it("numbers the events from the start sequence and gives each a unique id", () => {
    const events = make({ twoPointMisses: 3 });
    expect(events.map((e) => e.sequence)).toEqual([100, 101, 102]);
    expect(new Set(events.map((e) => e.client_uuid)).size).toBe(3);
  });

  it("tags every event as a correction", () => {
    expect(make({ twoPointMisses: 1, freeThrowMisses: 1 }).every((e) => isCorrectionEvent(e))).toBe(true);
    expect(isCorrectionEvent({ payload: { points: 2 } })).toBe(false);
  });

  it("adds nothing for blank or invalid counts", () => {
    expect(make({ twoPointMisses: -1, threePointMisses: NaN as unknown as number })).toEqual([]);
  });

  it("continues the sequence across several players", () => {
    const events = buildMissCorrections({
      gameId: "g",
      deviceId: "dev",
      startSequence: 10,
      period: 1,
      newUuid: uuid,
      entries: [
        { playerId: "a", teamId: "A", twoPointMisses: 1, threePointMisses: 0, freeThrowMisses: 0 },
        { playerId: "b", teamId: "B", twoPointMisses: 0, threePointMisses: 2, freeThrowMisses: 0 },
      ],
    });
    expect(events.map((e) => [e.player_id, e.sequence])).toEqual([
      ["a", 10],
      ["b", 11],
      ["b", 12],
    ]);
  });
});

describe("corrections feed the normal stats", () => {
  it("added misses change FG%, FT% and efficiency but leave points alone", () => {
    const base = (seq: number, type: string, payload: Record<string, unknown>): GameEvent =>
      ({
        id: `e${seq}`,
        client_uuid: `c${seq}`,
        game_id: "g",
        sequence: seq,
        event_type: type,
        team_id: "A",
        player_id: "p1",
        period: 1,
        clock_ms: null,
        payload,
        recorded_by_device_id: "dev",
        recorded_by_user_id: null,
        voided_by_event_id: null,
        created_at: "2026-01-01T00:00:00Z",
      }) as unknown as GameEvent;

    const original = [base(1, "shot_made", { points: 2 }), base(2, "shot_made", { points: 3 }), base(3, "free_throw_made", {})];
    const corrections = make({ twoPointMisses: 2, threePointMisses: 1, freeThrowMisses: 1 }).map(
      (c, i) => ({ ...base(50 + i, c.event_type, c.payload as Record<string, unknown>) }) as GameEvent,
    );

    const state = (events: GameEvent[]) =>
      computeLiveGameState({
        game: { home_team_id: "A", away_team_id: "B", status: "finalized" },
        allEvents: events,
        rosterByTeam: { A: ["p1"], B: [] },
        settings: DEFAULT_LEAGUE_SETTINGS,
      }).players.p1;

    const before = state(original);
    const after = state([...original, ...corrections]);

    expect(before.fieldGoalPct).toBe(1);
    expect(after.fieldGoalMade).toBe(2);
    expect(after.fieldGoalAttempted).toBe(5);
    expect(after.fieldGoalPct).toBeCloseTo(0.4);
    expect(after.ftAttempted).toBe(2);
    expect(after.points).toBe(before.points);
    // Three missed field goals and one missed free throw cost four efficiency points.
    expect(after.efficiency).toBe(before.efficiency - 4);
  });
});
