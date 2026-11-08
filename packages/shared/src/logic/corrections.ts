/**
 * Corrections added after a game was tracked, for plays the stat-keeper missed
 * (most often missed shots, which leave every player looking 100% from the
 * field). Like every other fix they are new events in the append-only log --
 * the original plays are never edited -- and each one is tagged
 * `source: "admin_correction"` so the box score can tell them apart and they
 * can be undone.
 */

export const CORRECTION_SOURCE = "admin_correction";

/** A single submission can't add more than this many misses of one kind for one player; it exists to catch a typo like 200 for 2. */
export const MAX_MISSES_PER_KIND = 60;

export interface MissCorrectionEntry {
  playerId: string;
  teamId: string;
  twoPointMisses: number;
  threePointMisses: number;
  freeThrowMisses: number;
}

export interface CorrectionEvent {
  client_uuid: string;
  game_id: string;
  sequence: number;
  event_type: "shot_missed" | "free_throw_missed";
  team_id: string;
  player_id: string;
  period: number;
  clock_ms: null;
  payload: { source: typeof CORRECTION_SOURCE; points?: 2 | 3 };
  recorded_by_device_id: string;
}

/** Whole, non-negative, capped. Anything else (blank, negative, text, a fraction) counts as zero. */
export function cleanCount(raw: unknown): number {
  const n = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(Math.floor(n), MAX_MISSES_PER_KIND);
}

/**
 * Builds the events for a set of added misses: one `shot_missed` per missed
 * field goal (with its value) and one `free_throw_missed` per missed free
 * throw, numbered from `startSequence`. A miss has no clock reading, and takes
 * the game's last period only because every event needs one -- a miss changes
 * no score, so the period doesn't move any total.
 */
export function buildMissCorrections(params: {
  gameId: string;
  deviceId: string;
  startSequence: number;
  period: number;
  entries: MissCorrectionEntry[];
  newUuid: () => string;
}): CorrectionEvent[] {
  const events: CorrectionEvent[] = [];
  let sequence = params.startSequence;

  const add = (entry: MissCorrectionEntry, kind: "two" | "three" | "ft", count: number) => {
    for (let i = 0; i < cleanCount(count); i++) {
      events.push({
        client_uuid: params.newUuid(),
        game_id: params.gameId,
        sequence: sequence++,
        event_type: kind === "ft" ? "free_throw_missed" : "shot_missed",
        team_id: entry.teamId,
        player_id: entry.playerId,
        period: params.period,
        clock_ms: null,
        payload: kind === "ft" ? { source: CORRECTION_SOURCE } : { source: CORRECTION_SOURCE, points: kind === "two" ? 2 : 3 },
        recorded_by_device_id: params.deviceId,
      });
    }
  };

  for (const entry of params.entries) {
    add(entry, "two", entry.twoPointMisses);
    add(entry, "three", entry.threePointMisses);
    add(entry, "ft", entry.freeThrowMisses);
  }
  return events;
}

export function isCorrectionEvent(evt: { payload: unknown }): boolean {
  return (evt.payload as { source?: string } | null)?.source === CORRECTION_SOURCE;
}
