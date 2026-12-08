/**
 * Who can play in one game. A team may list any number of players, but no more
 * than MAX_PLAYERS_PER_GAME of them can play. Each player takes one of those
 * places on first entering the game; once all are taken, the rest are locked out.
 */
import type { GameEvent } from "../types/entities";

export const MAX_PLAYERS_PER_GAME = 15;

type Evt = Pick<GameEvent, "event_type" | "team_id" | "player_id" | "payload">;

/** These can be given to someone on the bench who never plays, so they don't take a place. */
const BENCH_EVENTS = new Set(["warning", "technical", "ejection"]);

/**
 * The players who have taken a place: starters, substitutes and anyone with a
 * stat (a hand-entered box score has only stats). Pass events with voids already
 * removed, so undoing a substitution frees the place again.
 */
export function playersUsed(events: Evt[], teamId: string): Set<string> {
  const ids = new Set<string>();
  for (const evt of events) {
    if (evt.team_id !== teamId) continue;
    if (evt.event_type === "lineup_set") {
      (evt.payload as { player_ids: string[] }).player_ids.forEach((id) => ids.add(id));
    } else if (evt.event_type === "substitution") {
      const { player_in, player_out } = evt.payload as { player_in: string; player_out: string };
      ids.add(player_in);
      ids.add(player_out);
    } else if (evt.player_id && !BENCH_EVENTS.has(evt.event_type)) {
      ids.add(evt.player_id);
    }
  }
  return ids;
}

/** The listed players who can no longer enter, because every place is taken. */
export function lockedPlayers(used: ReadonlySet<string>, roster: string[]): string[] {
  return used.size >= MAX_PLAYERS_PER_GAME ? roster.filter((id) => !used.has(id)) : [];
}

/** True when bringing these players in would put more than the limit into one team's game. */
export function exceedsPlayerLimit(used: Iterable<string>, incoming: string[]): boolean {
  const already = new Set(used);
  const newcomers = incoming.filter((id) => !already.has(id));
  return newcomers.length > 0 && new Set([...already, ...newcomers]).size > MAX_PLAYERS_PER_GAME;
}

export const PLAYER_LIMIT_MESSAGE = `Only ${MAX_PLAYERS_PER_GAME} players can play in a game.`;
