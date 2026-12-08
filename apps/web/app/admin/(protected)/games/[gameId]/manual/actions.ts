"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createSupabaseAdminClient } from "../../../../../../lib/supabaseAdminClient";
import { isHeldByPhone } from "../../../../../../lib/abandonedGame";
import {
  buildManualBoxScore,
  cleanStat,
  filterVoidedEvents,
  hasTrackedStats,
  isEmptyManualLine,
  isManualEvent,
  MANUAL_STATS,
  MAX_PLAYERS_PER_GAME,
  type GameEvent,
  type ManualLine,
} from "@courtstats/shared";

const MAX_EVENTS_PER_SUBMIT = 3000;
const DEVICE_LABEL = "Website – stats typed in by hand";

function back(gameId: string, query: string): never {
  redirect(`/admin/games/${gameId}/manual?${query}`);
}

/** The league's "typed in by hand" device, created the first time; every event must name a device. */
async function manualDevice(supabase: ReturnType<typeof createSupabaseAdminClient>, leagueId: string): Promise<string | null> {
  const { data: found } = await supabase.from("device").select("id").eq("league_id", leagueId).eq("label", DEVICE_LABEL).limit(1);
  if (found && found.length > 0) return found[0].id as string;
  const { data: made } = await supabase.from("device").insert({ league_id: leagueId, label: DEVICE_LABEL, status: "unpaired" }).select("id").single();
  return (made?.id as string | undefined) ?? null;
}

/**
 * Saves a box score typed in from the paper scoresheet and marks the game Final.
 * Saving again replaces the previous entry (the old plays are voided, never deleted).
 * Refused for games tracked with the mobile app -- those use "Correct stats".
 */
export async function saveManualBoxScoreAction(formData: FormData) {
  const gameId = formData.get("gameId");
  if (typeof gameId !== "string") return;

  const supabase = createSupabaseAdminClient();
  const { data: game } = await supabase.from("game").select("id, season_id, home_team_id, away_team_id, status, lock_expires_at").eq("id", gameId).single();
  if (!game) back(gameId, "error=missing");
  if (isHeldByPhone(game!)) back(gameId, "error=live");
  const { data: season } = await supabase.from("season").select("league_id").eq("id", game!.season_id).single();
  if (!season) back(gameId, "error=missing");

  const { data: eventRows } = await supabase.from("game_event").select("*").eq("game_id", gameId).order("sequence", { ascending: true });
  const events = (eventRows ?? []) as GameEvent[];
  const live = filterVoidedEvents(events);
  if (hasTrackedStats(live)) back(gameId, "error=tracked");

  const { data: roster } = await supabase.from("roster_entry").select("team_id, player_id").in("team_id", [game!.home_team_id, game!.away_team_id]);
  const lines: ManualLine[] = (roster ?? []).map((r) => {
    const line = { playerId: r.player_id as string, teamId: r.team_id as string } as ManualLine;
    for (const k of MANUAL_STATS) line[k] = cleanStat(formData.get(`${k}_${r.player_id}`));
    return line;
  });

  // Made > attempted (a slip on the sheet) is saved as "attempted = made" rather than refused, so nothing typed is lost.
  if (lines.every((l) => MANUAL_STATS.every((k) => l[k] === 0))) back(gameId, "error=none");

  for (const teamId of [game!.home_team_id, game!.away_team_id]) {
    if (lines.filter((l) => l.teamId === teamId && !isEmptyManualLine(l)).length > MAX_PLAYERS_PER_GAME) back(gameId, "error=limit");
  }

  // Optional quarter scores: q1..q8 per team. Used only when every box of that team that matters is filled.
  let quarterScores: Record<string, number[]> | undefined;
  if (formData.get("useQuarters") === "on") {
    quarterScores = {};
    for (const teamId of [game!.home_team_id as string, game!.away_team_id as string]) {
      const qs: number[] = [];
      for (let q = 1; q <= 8; q++) {
        const raw = formData.get(`q${q}_${teamId}`);
        if (typeof raw === "string" && raw.trim() !== "") {
          while (qs.length < q - 1) qs.push(0);
          qs.push(Math.max(0, Math.floor(Number(raw) || 0)));
        }
      }
      if (qs.length > 0) quarterScores[teamId] = qs;
    }
  }

  const deviceId = await manualDevice(supabase, season!.league_id as string);
  if (!deviceId) back(gameId, "error=failed");

  let sequence = (events[events.length - 1]?.sequence ?? 0) + 1;
  const previous = live.filter(isManualEvent);
  const voids = previous.map((t) => ({
    client_uuid: randomUUID(),
    game_id: gameId,
    sequence: sequence++,
    event_type: "event_voided",
    team_id: null,
    player_id: null,
    period: 1,
    clock_ms: null,
    payload: { voids_client_uuid: t.client_uuid, reason: "manual_box_score_replaced" },
    recorded_by_device_id: deviceId!,
  }));

  // Quarter scores that can't be matched don't throw the whole sheet away: the stats are saved without them.
  let built = buildManualBoxScore({ gameId, deviceId: deviceId!, startSequence: sequence, lines, quarterScores, newUuid: randomUUID });
  let quarterWarning = "";
  if ("error" in built) {
    quarterWarning = `&warn=quarters&team=${built.teamId}`;
    built = buildManualBoxScore({ gameId, deviceId: deviceId!, startSequence: sequence, lines, newUuid: randomUUID });
  }
  const rows = [...voids, ...("events" in built ? built.events : [])];
  if (rows.length > MAX_EVENTS_PER_SUBMIT) back(gameId, "error=toomany");

  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await supabase.from("game_event").insert(rows.slice(i, i + 500));
    if (error) back(gameId, "error=failed");
  }

  await supabase
    .from("game")
    .update({ status: "finalized", finalized_at: new Date().toISOString(), locked_by_device_id: null, lock_expires_at: null })
    .eq("id", gameId);

  revalidatePath("/", "layout");
  back(gameId, `saved=1${quarterWarning}`);
}
