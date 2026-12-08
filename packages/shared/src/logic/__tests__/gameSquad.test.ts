import { describe, expect, it } from "vitest";
import { exceedsPlayerLimit, gameRoster, MAX_PLAYERS_PER_GAME } from "../gameSquad";
import { computeLiveGameState } from "../gameState";
import { validateEventPayload } from "../../types/events";
import { DEFAULT_LEAGUE_SETTINGS } from "../../types/settings";
import type { GameEvent } from "../../types/entities";

const roster = Array.from({ length: 18 }, (_, i) => `p${i + 1}`);
const squad = roster.slice(0, MAX_PLAYERS_PER_GAME);
const five = roster.slice(0, 5);

const event = (sequence: number, event_type: string, player_id: string | null, payload: Record<string, unknown>) =>
  ({ sequence, event_type, team_id: "H", player_id, payload, period: 1, clock_ms: null, client_uuid: `e${sequence}` }) as unknown as GameEvent;

const lineup = event(1, "lineup_set", null, { player_ids: five, squad_ids: squad });

describe("the 15-player game limit", () => {
  it("keeps the squad in the lineup event and refuses more than 15", () => {
    expect(validateEventPayload("lineup_set", { player_ids: five, squad_ids: squad }).squad_ids).toEqual(squad);
    expect(() => validateEventPayload("lineup_set", { player_ids: five, squad_ids: roster.slice(0, 16) })).toThrow();
  });

  it("leaves players outside the squad off the bench and out of the box score", () => {
    const state = computeLiveGameState({
      game: { home_team_id: "H", away_team_id: "A", status: "in_progress" },
      allEvents: [lineup],
      rosterByTeam: { H: roster, A: [] },
      settings: DEFAULT_LEAGUE_SETTINGS,
    });
    expect(state.home.benchPlayerIds).toEqual(squad.slice(5));
    expect(Object.keys(state.players)).toHaveLength(MAX_PLAYERS_PER_GAME);
  });

  it("keeps the whole roster when no squad was recorded, and never drops a player who has a play", () => {
    expect(gameRoster([event(1, "lineup_set", null, { player_ids: five })], { H: roster }).H).toEqual(roster);
    expect(gameRoster([lineup, event(2, "assist", "p17", {})], { H: roster }).H).toContain("p17");
  });

  it("refuses a 16th player but not more stats for the 15 already in", () => {
    const plays = squad.map((id, i) => event(i + 1, "assist", id, {}));
    expect(exceedsPlayerLimit(plays, "H", ["p16"])).toBe(true);
    expect(exceedsPlayerLimit(plays, "H", ["p1"])).toBe(false);
    expect(exceedsPlayerLimit(plays.slice(1), "H", ["p16"])).toBe(false);
  });
});
