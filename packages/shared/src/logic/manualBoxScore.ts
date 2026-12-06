/**
 * Box scores typed in by hand from a paper scoresheet, for games that were
 * not tracked with the mobile app. The website derives every stat from the
 * event log, so each typed total becomes that many plain events (a made 2,
 * a rebound, an assist...). Each one is tagged `source: "manual_box_score"`
 * so the game page knows there is no real play-by-play, and so a later
 * re-entry can void the previous set (the log is append-only, never edited).
 */

export const MANUAL_SOURCE = "manual_box_score";

/** One stat box can't hold more than this; it exists to catch a typo like 200 for 20. */
export const MAX_MANUAL_PER_STAT = 99;

export const MANUAL_STATS = ["m2", "a2", "m3", "a3", "mf", "af", "oreb", "dreb", "ast", "stl", "blk", "tov", "pf"] as const;
export type ManualStat = (typeof MANUAL_STATS)[number];

export interface ManualLine {
  playerId: string;
  teamId: string;
  m2: number; // 2-pt made
  a2: number; // 2-pt attempted (includes made)
  m3: number;
  a3: number;
  mf: number; // free throws made
  af: number; // free throws attempted (includes made)
  oreb: number;
  dreb: number;
  ast: number;
  stl: number;
  blk: number;
  tov: number;
  pf: number;
}

export interface ManualEvent {
  client_uuid: string;
  game_id: string;
  sequence: number;
  event_type: "shot_made" | "shot_missed" | "free_throw_made" | "free_throw_missed" | "rebound" | "assist" | "steal" | "block" | "turnover" | "foul_personal";
  team_id: string;
  player_id: string;
  period: number;
  clock_ms: null;
  payload: Record<string, unknown> & { source: typeof MANUAL_SOURCE };
  recorded_by_device_id: string;
}

/** Whole, non-negative, capped. Blank, text, negative or a fraction count as zero (fractions round down). */
export function cleanStat(raw: unknown): number {
  if (raw === null || raw === undefined || raw === "") return 0;
  const n = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(Math.floor(n), MAX_MANUAL_PER_STAT);
}

export function manualPoints(l: Pick<ManualLine, "m2" | "m3" | "mf">): number {
  return l.m2 * 2 + l.m3 * 3 + l.mf;
}

export function isEmptyManualLine(l: ManualLine): boolean {
  return MANUAL_STATS.every((k) => l[k] === 0);
}

/** Problems a person must fix before saving, e.g. more made than attempted. Empty = fine. */
export function manualLineProblems(l: ManualLine): string[] {
  const out: string[] = [];
  if (l.a2 > 0 && l.m2 > l.a2) out.push("2-pt made is more than 2-pt attempted");
  if (l.a3 > 0 && l.m3 > l.a3) out.push("3-pt made is more than 3-pt attempted");
  if (l.af > 0 && l.mf > l.af) out.push("free throws made is more than attempted");
  return out;
}

/**
 * Attempted boxes are optional: left blank (0) they mean "same as made", because
 * many paper sheets only count baskets. Returns the attempts actually used.
 */
export function effectiveAttempts(l: ManualLine): { a2: number; a3: number; af: number } {
  return { a2: Math.max(l.a2, l.m2), a3: Math.max(l.a3, l.m3), af: Math.max(l.af, l.mf) };
}

/**
 * Splits a team's baskets over the quarters so the score by quarter matches
 * the sheet. Each scoring play (3, 2 or 1 point) goes to a quarter, largest
 * first, into the quarter with the most points still to fill. Returns, for
 * each play in the order given, its quarter (1-based) -- or null when the
 * plays can't add up to those quarter scores.
 */
export function splitIntoQuarters(plays: number[], quarterTargets: number[]): number[] | null {
  const total = plays.reduce((s, p) => s + p, 0);
  if (quarterTargets.reduce((s, q) => s + q, 0) !== total) return null;
  const left = quarterTargets.slice();
  const order = plays.map((p, i) => ({ p, i })).sort((a, b) => b.p - a.p);
  const result = new Array<number>(plays.length);
  for (const { p, i } of order) {
    let best = -1;
    for (let q = 0; q < left.length; q++) if (left[q] >= p && (best < 0 || left[q] > left[best])) best = q;
    if (best < 0) return null;
    left[best] -= p;
    result[i] = best + 1;
  }
  return left.every((x) => x === 0) ? result : null;
}

/**
 * Builds the events for a hand-entered box score, numbered from `startSequence`.
 * Without quarter scores every play is put in quarter 1 (the box score and final
 * score don't depend on it). With `quarterScores` (per team, one number per
 * quarter, overtime included) the baskets are spread so the score by quarter
 * matches; if they can't add up, returns `{ error: teamId }`.
 */
export function buildManualBoxScore(params: {
  gameId: string;
  deviceId: string;
  startSequence: number;
  lines: ManualLine[];
  quarterScores?: Record<string, number[]>;
  newUuid: () => string;
}): { events: ManualEvent[] } | { error: "quarters"; teamId: string } {
  const lines = params.lines.filter((l) => !isEmptyManualLine(l));

  // Quarter for each scoring play, per team, in the order the plays are generated below.
  const quarterOf: Record<string, number[]> = {};
  if (params.quarterScores) {
    for (const [teamId, targets] of Object.entries(params.quarterScores)) {
      const plays: number[] = [];
      for (const l of lines.filter((x) => x.teamId === teamId)) {
        for (let i = 0; i < l.m3; i++) plays.push(3);
        for (let i = 0; i < l.m2; i++) plays.push(2);
        for (let i = 0; i < l.mf; i++) plays.push(1);
      }
      const split = splitIntoQuarters(plays, targets);
      if (!split) return { error: "quarters", teamId };
      quarterOf[teamId] = split;
    }
  }
  const nextScoringQuarter: Record<string, number> = {};
  const scoringQuarter = (teamId: string): number => {
    const list = quarterOf[teamId];
    if (!list) return 1;
    const i = nextScoringQuarter[teamId] ?? 0;
    nextScoringQuarter[teamId] = i + 1;
    return list[i] ?? 1;
  };

  const events: ManualEvent[] = [];
  let sequence = params.startSequence;
  const add = (l: ManualLine, type: ManualEvent["event_type"], count: number, extra: Record<string, unknown> = {}, scoring = false) => {
    for (let i = 0; i < count; i++) {
      events.push({
        client_uuid: params.newUuid(),
        game_id: params.gameId,
        sequence: sequence++,
        event_type: type,
        team_id: l.teamId,
        player_id: l.playerId,
        period: scoring ? scoringQuarter(l.teamId) : 1,
        clock_ms: null,
        payload: { source: MANUAL_SOURCE, ...extra },
        recorded_by_device_id: params.deviceId,
      });
    }
  };

  // Same order as the quarter split above: 3s, 2s, free throws -- then everything else.
  for (const l of lines) {
    const att = effectiveAttempts(l);
    add(l, "shot_made", l.m3, { points: 3 }, true);
    add(l, "shot_made", l.m2, { points: 2 }, true);
    add(l, "free_throw_made", l.mf, {}, true);
    add(l, "shot_missed", att.a3 - l.m3, { points: 3 });
    add(l, "shot_missed", att.a2 - l.m2, { points: 2 });
    add(l, "free_throw_missed", att.af - l.mf);
    add(l, "rebound", l.oreb, { kind: "offensive", team_rebound: false });
    add(l, "rebound", l.dreb, { kind: "defensive", team_rebound: false });
    add(l, "assist", l.ast);
    add(l, "steal", l.stl);
    add(l, "block", l.blk);
    add(l, "turnover", l.tov, { team_turnover: false });
    add(l, "foul_personal", l.pf);
  }
  return { events };
}

export function isManualEvent(evt: { payload: unknown }): boolean {
  return (evt.payload as { source?: string } | null)?.source === MANUAL_SOURCE;
}

/**
 * Bookkeeping events that carry no stats (ending the game, quarter start/end,
 * clock, starting five, timeouts). A game whose app record holds only these --
 * e.g. it was opened and then ended on the phone without tracking -- can still
 * have its stats typed in by hand.
 */
const NO_STAT_EVENTS = new Set([
  "game_finalized",
  "period_start",
  "period_end",
  "clock_sync",
  "clock_start",
  "clock_stop",
  "lineup_set",
  "timeout",
  "timeout_expired",
  "event_voided",
]);

/** True when the app recorded real stats (shots, rebounds, fouls...) for this game. Pass events with voids already removed. */
export function hasTrackedStats(events: Array<{ event_type: string; payload: unknown }>): boolean {
  return events.some((e) => !NO_STAT_EVENTS.has(e.event_type) && !isManualEvent(e));
}

/** True when the game's stats were typed in by hand (and nothing was tracked). Pass events with voids already removed. */
export function isTypedByHand(events: Array<{ event_type: string; payload: unknown }>): boolean {
  return events.some(isManualEvent) && !hasTrackedStats(events);
}
