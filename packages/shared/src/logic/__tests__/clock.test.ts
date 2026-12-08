import { describe, it, expect } from "vitest";
import { computeMinutesMsForPlayer } from "../clock";
import { makeEventBuilder, PERIOD_MS } from "./testHelpers";

describe("computeMinutesMsForPlayer", () => {
  it("returns null when the clock is off (no clock_ms readings at all)", () => {
    const event = makeEventBuilder();
    const events = [
      event("lineup_set", "home", null, { player_ids: ["p1", "p2", "p3", "p4", "p5"] }, null, 1),
      event("substitution", "home", null, { player_in: "p6", player_out: "p1" }, null, 1),
    ];
    expect(computeMinutesMsForPlayer("p6", events)).toBeNull();
  });

  it("credits a simple sub-in to sub-out stint within one period", () => {
    const event = makeEventBuilder();
    const events = [
      event("substitution", "home", null, { player_in: "p1", player_out: "p2" }, 400_000, 1),
      event("substitution", "home", null, { player_in: "p2", player_out: "p1" }, 250_000, 1),
    ];
    expect(computeMinutesMsForPlayer("p1", events)).toBe(150_000);
  });

  it("credits a player on court when the period ends (spec 6.9)", () => {
    const event = makeEventBuilder();
    const events = [
      event("lineup_set", "home", null, { player_ids: ["p1", "p2", "p3", "p4", "p5"] }, PERIOD_MS, 1),
      event("period_end", null, null, { period: 1 }, 0, 1),
    ];
    expect(computeMinutesMsForPlayer("p1", events)).toBe(PERIOD_MS);
  });

  it("carries a player across a period boundary when no lineup_set exists for the new period", () => {
    // There is only ever one lineup_set, at game start (spec 6.13) — a
    // player who stays on court must keep accumulating minutes through
    // period_start events in later periods, not just the first one.
    const event = makeEventBuilder();
    const events = [
      event("lineup_set", "home", null, { player_ids: ["p1", "p2", "p3", "p4", "p5"] }, PERIOD_MS, 1),
      event("period_end", null, null, { period: 1 }, 0, 1),
      event("period_start", null, null, { period: 2 }, PERIOD_MS, 2),
      event("period_end", null, null, { period: 2 }, 0, 2),
    ];
    expect(computeMinutesMsForPlayer("p1", events)).toBe(PERIOD_MS * 2);
  });

  it("does not carry a player across the boundary once they've been subbed out", () => {
    const event = makeEventBuilder();
    const events = [
      event("lineup_set", "home", null, { player_ids: ["p1", "p2", "p3", "p4", "p5"] }, PERIOD_MS, 1),
      event("substitution", "home", null, { player_in: "p6", player_out: "p1" }, 100_000, 1),
      event("period_end", null, null, { period: 1 }, 0, 1),
      event("period_start", null, null, { period: 2 }, PERIOD_MS, 2),
      event("period_end", null, null, { period: 2 }, 0, 2),
    ];
    // p1 played 10:00 - 1:40 = 8:20 of period 1, then sat the rest of the game
    expect(computeMinutesMsForPlayer("p1", events)).toBe(PERIOD_MS - 100_000);
  });

  it("does not credit a stint while the clock is stopped between two identical readings", () => {
    // A stopped clock never changes its reading, so two events sharing the
    // same clock_ms contribute zero duration on their own — the tracker
    // does not need a perfect clock, only one correct at substitution time.
    const event = makeEventBuilder();
    const events = [
      event("substitution", "home", null, { player_in: "p1", player_out: "p2" }, 300_000, 1),
      event("foul_personal", "home", "p3", {}, 300_000, 1), // clock stopped, same reading
      event("substitution", "home", null, { player_in: "p2", player_out: "p1" }, 300_000, 1),
    ];
    expect(computeMinutesMsForPlayer("p1", events)).toBe(0);
  });
});

import { startingClockMsForNextPeriod } from "../clock";

describe("startingClockMsForNextPeriod", () => {
  const base = { regulationPeriods: 4, periodLengthMinutes: 10, overtimeLengthMinutes: 5 };
  const ms = (min: number) => min * 60_000;

  it("resets to the full quarter length after quarters 1 to 3, tied or not", () => {
    for (const endedPeriod of [1, 2, 3]) {
      expect(startingClockMsForNextPeriod({ ...base, endedPeriod, tied: false })).toBe(ms(10));
      expect(startingClockMsForNextPeriod({ ...base, endedPeriod, tied: true })).toBe(ms(10));
    }
  });

  it("starts a 5:00 overtime when the 4th quarter ends tied", () => {
    expect(startingClockMsForNextPeriod({ ...base, endedPeriod: 4, tied: true })).toBe(ms(5));
  });

  it("does not use the overtime length when the 4th quarter ends with a winner", () => {
    expect(startingClockMsForNextPeriod({ ...base, endedPeriod: 4, tied: false })).toBe(ms(10));
  });

  it("keeps playing 5:00 overtimes while the score stays tied", () => {
    expect(startingClockMsForNextPeriod({ ...base, endedPeriod: 5, tied: true })).toBe(ms(5));
    expect(startingClockMsForNextPeriod({ ...base, endedPeriod: 6, tied: true })).toBe(ms(5));
  });

  it("follows a league's own quarter and overtime lengths", () => {
    const custom = { regulationPeriods: 2, periodLengthMinutes: 20, overtimeLengthMinutes: 3 };
    expect(startingClockMsForNextPeriod({ ...custom, endedPeriod: 1, tied: true })).toBe(ms(20));
    expect(startingClockMsForNextPeriod({ ...custom, endedPeriod: 2, tied: true })).toBe(ms(3));
  });
});

import { computeLiveGameState } from "../gameState";
import { DEFAULT_LEAGUE_SETTINGS } from "../../types/settings";
import type { GameEvent } from "../../types/entities";

describe("the clock a new period opens with", () => {
  const evt = (sequence: number, event_type: string, clock_ms: number | null, payload: Record<string, unknown>): GameEvent =>
    ({
      id: `e${sequence}`,
      client_uuid: `c${sequence}`,
      game_id: "g",
      sequence,
      event_type,
      team_id: null,
      player_id: null,
      period: 1,
      clock_ms,
      payload,
      recorded_by_device_id: "d",
      recorded_by_user_id: null,
      voided_by_event_id: null,
      created_at: "2026-01-01T00:00:00Z",
    }) as unknown as GameEvent;

  const readingAfter = (periodStartClock: number) =>
    computeLiveGameState({
      game: { home_team_id: "H", away_team_id: "A", status: "in_progress" },
      allEvents: [
        evt(1, "period_start", 600_000, { period: 1 }),
        evt(2, "period_end", 192_000, { period: 1 }), // quarter ended with 3:12 on the clock
        evt(3, "period_start", periodStartClock, { period: 2 }),
      ],
      rosterByTeam: { H: [], A: [] },
      settings: DEFAULT_LEAGUE_SETTINGS,
    });

  it("opens at 10:00 when the reset happens before the new period is recorded", () => {
    const state = readingAfter(600_000);
    expect(state.currentPeriod).toBe(2);
    expect(state.lastKnownClockMs).toBe(600_000);
  });

  it("would reopen at the old quarter's leftover time if the reset came after (the bug)", () => {
    expect(readingAfter(192_000).lastKnownClockMs).toBe(192_000);
  });
});
