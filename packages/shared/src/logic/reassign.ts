/**
 * Moving one player's game to another, for when the stat-keeper recorded the
 * wrong player. The log is append-only, so a `player_reassigned` event says who
 * to read as whom; every earlier play of that game (lineups and substitutions
 * included, so minutes and plus/minus follow) is then read as the other player.
 * Voiding the event undoes the move.
 */
import type { GameEvent } from "../types/entities";

export interface Reassignment {
  from_player_id: string;
  to_player_id: string;
}

/** Applies any moves to a list of events and drops the move events themselves. Pass events with voids already removed. */
export function applyReassignments(events: GameEvent[]): GameEvent[] {
  const moves = events.filter((e) => e.event_type === "player_reassigned").sort((a, b) => a.sequence - b.sequence);
  if (moves.length === 0) return events;

  let out = events.filter((e) => e.event_type !== "player_reassigned");
  for (const move of moves) {
    const { from_player_id: from, to_player_id: to } = move.payload as unknown as Reassignment;
    const swap = (id: string) => (id === from ? to : id);
    out = out.map((evt) => {
      // Scoped to one game: callers may pass several games' events together.
      if (evt.game_id !== move.game_id || evt.team_id !== move.team_id || evt.sequence > move.sequence) return evt;
      let payload = evt.payload;
      if (evt.event_type === "lineup_set") {
        const p = evt.payload as unknown as { player_ids: string[] };
        payload = { ...p, player_ids: p.player_ids.map(swap) } as typeof evt.payload;
      } else if (evt.event_type === "substitution") {
        const p = evt.payload as unknown as { player_in: string; player_out: string };
        payload = { ...p, player_in: swap(p.player_in), player_out: swap(p.player_out) } as typeof evt.payload;
      }
      return { ...evt, payload, player_id: evt.player_id === from ? to : evt.player_id };
    });
  }
  return out;
}

/** Whether a player appears anywhere in the game: lineup, substitution or any play. Pass events with voids already removed. */
export function appearsInGame(events: GameEvent[], playerId: string): boolean {
  return events.some((evt) => {
    if (evt.player_id === playerId) return true;
    if (evt.event_type === "lineup_set") return (evt.payload as unknown as { player_ids: string[] }).player_ids.includes(playerId);
    if (evt.event_type === "substitution") {
      const p = evt.payload as unknown as { player_in: string; player_out: string };
      return p.player_in === playerId || p.player_out === playerId;
    }
    return false;
  });
}
