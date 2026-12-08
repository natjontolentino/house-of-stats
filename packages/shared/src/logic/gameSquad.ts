/**
 * Who can play in one game. A team may register any number of players for the
 * season, but no more than MAX_PLAYERS_PER_GAME of them can play in a game.
 * For a bigger team the tracker records who is playing (`squad_ids` on that
 * team's lineup_set event) and everyone else is left out of the game.
 */
import type { GameEvent } from "../types/entities";

export const MAX_PLAYERS_PER_GAME = 15;

type Evt = Pick<GameEvent, "event_type" | "team_id" | "player_id" | "payload">;

/** Everyone who appears in a team's plays: starters, substitutes and anyone credited with something. Pass events with voids already removed. */
export function playersInPlays(events: Evt[], teamId: string): Set<string> {
  const ids = new Set<string>();
  for (const evt of events) {
    if (evt.team_id !== teamId) continue;
    if (evt.event_type === "lineup_set") {
      (evt.payload as { player_ids: string[] }).player_ids.forEach((id) => ids.add(id));
    } else if (evt.event_type === "substitution") {
      const { player_in, player_out } = evt.payload as { player_in: string; player_out: string };
      ids.add(player_in);
      ids.add(player_out);
    } else if (evt.player_id) {
      ids.add(evt.player_id);
    }
  }
  return ids;
}

/**
 * The season roster narrowed to the players in this game. A team with no
 * recorded squad keeps its whole roster. Anyone who has a play is always kept,
 * so no recorded stat can drop out of a box score. Pass events with voids
 * already removed.
 */
export function gameRoster(events: Evt[], rosterByTeam: Record<string, string[]>): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const [teamId, roster] of Object.entries(rosterByTeam)) {
    let squad: string[] | undefined;
    for (const evt of events) {
      if (evt.event_type === "lineup_set" && evt.team_id === teamId) squad = (evt.payload as { squad_ids?: string[] }).squad_ids;
    }
    if (!squad) {
      out[teamId] = roster;
      continue;
    }
    const keep = new Set([...squad, ...playersInPlays(events, teamId)]);
    out[teamId] = roster.filter((id) => keep.has(id));
  }
  return out;
}

/** True when giving these players stats would put more than the limit into one team's game. */
export function exceedsPlayerLimit(events: Evt[], teamId: string, addedPlayerIds: string[]): boolean {
  const already = playersInPlays(events, teamId);
  const newcomers = addedPlayerIds.filter((id) => !already.has(id));
  return newcomers.length > 0 && new Set([...already, ...newcomers]).size > MAX_PLAYERS_PER_GAME;
}
