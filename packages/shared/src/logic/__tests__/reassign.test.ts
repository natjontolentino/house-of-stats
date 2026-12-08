import { describe, expect, it } from "vitest";
import { appearsInGame } from "../reassign";
import { computeLiveGameState, filterVoidedEvents } from "../gameState";
import { DEFAULT_LEAGUE_SETTINGS } from "../../types/settings";
import type { GameEvent } from "../../types/entities";

const roster = ["a", "b", "c", "d", "e", "f", "g"];

const event = (sequence: number, event_type: string, player_id: string | null, payload: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) =>
  ({ sequence, event_type, game_id: "g1", team_id: "H", player_id, payload, period: 1, clock_ms: 600_000 - sequence * 1000, client_uuid: `e${sequence}`, ...extra }) as unknown as GameEvent;

// "a" was recorded as playing, but it was really "g".
const game = [
  event(1, "lineup_set", null, { player_ids: ["a", "b", "c", "d", "e"] }),
  event(2, "shot_made", "a", { points: 3 }),
  event(3, "foul_personal", "a"),
  event(4, "substitution", null, { player_in: "f", player_out: "a" }),
  event(5, "substitution", null, { player_in: "a", player_out: "f" }),
  event(6, "assist", "b"),
];
const move = event(7, "player_reassigned", null, { from_player_id: "a", to_player_id: "g" });

const stateOf = (events: GameEvent[]) =>
  computeLiveGameState({
    game: { home_team_id: "H", away_team_id: "A", status: "finalized" },
    allEvents: events,
    rosterByTeam: { H: roster, A: [] },
    settings: DEFAULT_LEAGUE_SETTINGS,
  });

describe("moving stats to another player", () => {
  it("moves points, fouls, court time and plus/minus, and leaves the first player with nothing", () => {
    const before = stateOf(game).players.a;
    const after = stateOf([...game, move]);
    expect(after.players.g).toEqual({ ...before, playerId: "g" });
    expect(after.players.a.points).toBe(0);
    expect(after.players.a.personalFouls).toBe(0);
    expect(after.home.score).toBe(3);
    expect(after.home.onCourtPlayerIds).toContain("g");
    expect(after.home.onCourtPlayerIds).not.toContain("a");
    expect(appearsInGame(filterVoidedEvents([...game, move]), "a")).toBe(false);
  });

  it("is undone by voiding it", () => {
    const undo = event(8, "event_voided", null, { voids_client_uuid: move.client_uuid }, { team_id: null });
    expect(stateOf([...game, move, undo]).players).toEqual(stateOf(game).players);
  });

  it("only touches that game, and not plays added after the move", () => {
    const otherGame = event(2, "shot_made", "a", { points: 2 }, { game_id: "g2", client_uuid: "x" });
    const later = event(8, "assist", "a");
    const read = filterVoidedEvents([...game, move, otherGame, later]);
    expect(read.filter((e) => e.player_id === "a").map((e) => e.client_uuid)).toEqual(["x", "e8"]);
  });
});
