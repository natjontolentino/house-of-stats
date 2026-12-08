import { describe, expect, it } from "vitest";
import { exceedsPlayerLimit, MAX_PLAYERS_PER_GAME, playersUsed } from "../gameSquad";
import { computeLiveGameState, filterVoidedEvents } from "../gameState";
import { validateSubstitution } from "../eventFactory";
import { DEFAULT_LEAGUE_SETTINGS } from "../../types/settings";
import type { GameEvent } from "../../types/entities";

const roster = Array.from({ length: 20 }, (_, i) => `p${i + 1}`);
const five = roster.slice(0, 5);

const event = (sequence: number, event_type: string, player_id: string | null, payload: Record<string, unknown>) =>
  ({ sequence, event_type, team_id: "H", player_id, payload, period: 1, clock_ms: null, client_uuid: `e${sequence}` }) as unknown as GameEvent;

const lineup = event(1, "lineup_set", null, { player_ids: five });
// p6, p7, ... come in one at a time, each replacing the player who came in before.
const subs = (count: number) =>
  Array.from({ length: count }, (_, i) => event(i + 2, "substitution", null, { player_in: roster[5 + i], player_out: roster[4 + i] }));

const stateAfter = (events: GameEvent[]) =>
  computeLiveGameState({
    game: { home_team_id: "H", away_team_id: "A", status: "in_progress" },
    allEvents: events,
    rosterByTeam: { H: roster, A: [] },
    settings: DEFAULT_LEAGUE_SETTINGS,
  });

describe("the 15-player game limit", () => {
  it("keeps every listed player available while there are places left", () => {
    const state = stateAfter([lineup, ...subs(9)]); // 14 have played
    expect(state.home.usedPlayerIds).toHaveLength(14);
    expect(state.home.lockedPlayerIds).toEqual([]);
    expect(state.home.benchPlayerIds).toHaveLength(15);
  });

  it("locks the rest once the 15th player comes in, but lets players who already played return", () => {
    const state = stateAfter([lineup, ...subs(10)]);
    expect(state.home.lockedPlayerIds).toEqual(roster.slice(MAX_PLAYERS_PER_GAME));
    // p5 started and has since sat down; p16 has never played.
    expect(state.home.benchPlayerIds).toContain("p5");
    expect(state.home.benchPlayerIds).not.toContain("p16");
    const { onCourtPlayerIds, lockedPlayerIds } = state.home;
    expect(validateSubstitution(onCourtPlayerIds, "p2", "p16", [], lockedPlayerIds).reason).toBe("in_over_limit");
    expect(validateSubstitution(onCourtPlayerIds, "p2", "p5", [], lockedPlayerIds).valid).toBe(true);
    // The box score still lists everyone.
    expect(Object.keys(state.players)).toHaveLength(20);
  });

  it("frees the place when the substitution is undone", () => {
    const undo = { ...event(20, "event_voided", null, { voids_client_uuid: "e11" }), team_id: null };
    expect(stateAfter([lineup, ...subs(10), undo]).home.lockedPlayerIds).toEqual([]);
  });

  it("does not use a place for a warning or technical given on the bench", () => {
    const used = playersUsed(filterVoidedEvents([lineup, event(2, "technical", "p18", {})]), "H");
    expect(used.has("p18")).toBe(false);
  });

  it("refuses a set of newcomers that would pass 15", () => {
    const thirteen = roster.slice(0, 13);
    expect(exceedsPlayerLimit(thirteen, ["p14", "p15"])).toBe(false);
    expect(exceedsPlayerLimit(thirteen, ["p14", "p15", "p16"])).toBe(true);
    expect(exceedsPlayerLimit(roster.slice(0, 16), ["p1"])).toBe(false);
  });
});
