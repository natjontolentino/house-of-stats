"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createSupabaseAdminClient } from "../../../../../../lib/supabaseAdminClient";
import { isHeldByPhone } from "../../../../../../lib/abandonedGame";
import { appearsInGame, buildMissCorrections, cleanCount, exceedsPlayerLimit, filterVoidedEvents, isCorrectionEvent, playersUsed, type GameEvent } from "@courtstats/shared";

type Kind = "two" | "three" | "ft";
const MAX_EVENTS_PER_SUBMIT = 400;

function back(gameId: string, query: string): never {
  redirect(`/admin/games/${gameId}/stats?${query}`);
}

function refresh() {
  revalidatePath("/", "layout");
}

/** The recording device of the game's existing events, so added events satisfy the same device link as the originals. */
function recordingDevice(events: Array<{ recorded_by_device_id: string }>): string | null {
  const counts = new Map<string, number>();
  for (const e of events) counts.set(e.recorded_by_device_id, (counts.get(e.recorded_by_device_id) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

async function loadGameEvents(gameId: string) {
  const supabase = createSupabaseAdminClient();
  const { data } = await supabase.from("game_event").select("*").eq("game_id", gameId).order("sequence", { ascending: true });
  return { supabase, events: (data ?? []) as GameEvent[] };
}

/** Adds missed shots / free throws the stat-keeper didn't record, as new events on the game. */
export async function addMissesAction(formData: FormData) {
  const gameId = formData.get("gameId");
  if (typeof gameId !== "string") return;

  const { supabase, events } = await loadGameEvents(gameId);
  if (events.length === 0) back(gameId, "error=empty");

  const { data: game } = await supabase.from("game").select("home_team_id, away_team_id").eq("id", gameId).single();
  if (!game) back(gameId, "error=empty");

  const { data: roster } = await supabase
    .from("roster_entry")
    .select("team_id, player_id")
    .in("team_id", [game!.home_team_id, game!.away_team_id]);

  const entries = (roster ?? [])
    .map((r) => ({
      playerId: r.player_id as string,
      teamId: r.team_id as string,
      twoPointMisses: cleanCount(formData.get(`m2_${r.player_id}`)),
      threePointMisses: cleanCount(formData.get(`m3_${r.player_id}`)),
      freeThrowMisses: cleanCount(formData.get(`mf_${r.player_id}`)),
    }))
    .filter((e) => e.twoPointMisses + e.threePointMisses + e.freeThrowMisses > 0);

  if (entries.length === 0) back(gameId, "error=none");

  const played = filterVoidedEvents(events);
  for (const teamId of [game!.home_team_id as string, game!.away_team_id as string]) {
    const ids = entries.filter((e) => e.teamId === teamId).map((e) => e.playerId);
    if (exceedsPlayerLimit(playersUsed(played, teamId), ids)) back(gameId, "error=limit");
  }

  const deviceId = recordingDevice(events);
  if (!deviceId) back(gameId, "error=empty");

  const lastEvent = events[events.length - 1];
  const rows = buildMissCorrections({
    gameId,
    deviceId: deviceId!,
    startSequence: lastEvent.sequence + 1,
    period: Math.max(...events.map((e) => e.period)),
    entries,
    newUuid: randomUUID,
  });
  if (rows.length > MAX_EVENTS_PER_SUBMIT) back(gameId, "error=toomany");

  const { error } = await supabase.from("game_event").insert(rows);
  if (error) back(gameId, "error=failed");

  refresh();
  back(gameId, `added=${rows.length}`);
}

/**
 * Gives one player's whole game (stats, fouls, time on court) to a teammate who
 * didn't play, for when the wrong player was recorded. See logic/reassign.ts.
 */
export async function movePlayerStatsAction(formData: FormData) {
  const gameId = formData.get("gameId");
  const teamId = formData.get("teamId");
  const from = formData.get("fromPlayerId");
  const to = formData.get("toPlayerId");
  if (typeof gameId !== "string" || typeof teamId !== "string" || typeof from !== "string" || typeof to !== "string") return;
  if (!from || !to || from === to) back(gameId, "error=movepick");

  const { supabase, events } = await loadGameEvents(gameId);
  const { data: game } = await supabase.from("game").select("home_team_id, away_team_id, status, lock_expires_at").eq("id", gameId).single();
  if (!game || events.length === 0) back(gameId, "error=empty");
  if (isHeldByPhone(game!)) back(gameId, "error=live");
  if (teamId !== game!.home_team_id && teamId !== game!.away_team_id) back(gameId, "error=movepick");

  const { data: roster } = await supabase.from("roster_entry").select("player_id").eq("team_id", teamId).in("player_id", [from, to]);
  if ((roster ?? []).length !== 2) back(gameId, "error=movepick");

  const played = filterVoidedEvents(events);
  if (!appearsInGame(played, from)) back(gameId, "error=movepick");
  if (appearsInGame(played, to)) back(gameId, "error=moveplayed");

  const deviceId = recordingDevice(events);
  if (!deviceId) back(gameId, "error=empty");

  const { error } = await supabase.from("game_event").insert({
    client_uuid: randomUUID(),
    game_id: gameId,
    sequence: events[events.length - 1].sequence + 1,
    event_type: "player_reassigned",
    team_id: teamId,
    player_id: null,
    period: Math.max(...events.map((e) => e.period)),
    clock_ms: null,
    payload: { from_player_id: from, to_player_id: to, source: "admin_correction" },
    recorded_by_device_id: deviceId,
  });
  if (error) back(gameId, "error=failed");

  refresh();
  back(gameId, "moved=1");
}

/** Puts a moved player's stats back, by voiding the move. */
export async function undoMoveAction(formData: FormData) {
  const gameId = formData.get("gameId");
  const moveUuid = formData.get("moveUuid");
  if (typeof gameId !== "string" || typeof moveUuid !== "string") return;

  const { supabase, events } = await loadGameEvents(gameId);
  const voided = events.some((e) => e.event_type === "event_voided" && (e.payload as { voids_client_uuid?: string }).voids_client_uuid === moveUuid);
  const move = events.find((e) => e.event_type === "player_reassigned" && e.client_uuid === moveUuid);
  const deviceId = recordingDevice(events);
  if (!move || voided || !deviceId) back(gameId, "error=nothing");

  const { error } = await supabase.from("game_event").insert({
    client_uuid: randomUUID(),
    game_id: gameId,
    sequence: events[events.length - 1].sequence + 1,
    event_type: "event_voided",
    team_id: null,
    player_id: null,
    period: move!.period,
    clock_ms: null,
    payload: { voids_client_uuid: moveUuid, reason: "admin_correction_undo" },
    recorded_by_device_id: deviceId,
  });
  if (error) back(gameId, "error=failed");

  refresh();
  back(gameId, "moveundone=1");
}

function matchesKind(evt: GameEvent, kind: Kind): boolean {
  if (kind === "ft") return evt.event_type === "free_throw_missed";
  const points = (evt.payload as { points?: number }).points;
  return evt.event_type === "shot_missed" && points === (kind === "two" ? 2 : 3);
}

/** Undoes every correction of one kind for one player (voiding them, never deleting), e.g. after a typo. */
export async function undoCorrectionsAction(formData: FormData) {
  const gameId = formData.get("gameId");
  const playerId = formData.get("playerId");
  const kind = formData.get("kind");
  if (typeof gameId !== "string" || typeof playerId !== "string" || (kind !== "two" && kind !== "three" && kind !== "ft")) return;

  const { supabase, events } = await loadGameEvents(gameId);
  const targets = filterVoidedEvents(events).filter((e) => e.player_id === playerId && isCorrectionEvent(e) && matchesKind(e, kind));
  if (targets.length === 0) back(gameId, "error=nothing");

  const deviceId = recordingDevice(events);
  if (!deviceId) back(gameId, "error=empty");

  const period = Math.max(...events.map((e) => e.period));
  let sequence = events[events.length - 1].sequence + 1;
  const voids = targets.map((t) => ({
    client_uuid: randomUUID(),
    game_id: gameId,
    sequence: sequence++,
    event_type: "event_voided",
    team_id: null,
    player_id: null,
    period,
    clock_ms: null,
    payload: { voids_client_uuid: t.client_uuid, reason: "admin_correction_undo" },
    recorded_by_device_id: deviceId,
  }));

  const { error } = await supabase.from("game_event").insert(voids);
  if (error) back(gameId, "error=failed");

  refresh();
  back(gameId, `undone=${voids.length}`);
}
