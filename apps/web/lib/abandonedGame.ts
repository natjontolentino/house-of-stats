/**
 * A game the tracker phone opened (so it shows "Live") but where nothing was
 * ever recorded and the phone has let go of it (its lock has expired). It is
 * treated like a scheduled game: it can be deleted, and its stats can be
 * typed in by hand.
 */
export function isOpenedButEmpty(
  game: { status: string; lock_expires_at: string | null },
  hasEvents: boolean,
  now: number = Date.now(),
): boolean {
  if (game.status !== "in_progress" || hasEvents) return false;
  return !game.lock_expires_at || Date.parse(game.lock_expires_at) < now;
}

/** True while a tracker phone holds the game (it is being tracked right now). */
export function isHeldByPhone(game: { status: string; lock_expires_at: string | null }, now: number = Date.now()): boolean {
  return game.status === "in_progress" && !!game.lock_expires_at && Date.parse(game.lock_expires_at) >= now;
}
