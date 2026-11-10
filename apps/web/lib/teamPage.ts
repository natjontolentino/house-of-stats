import { createSupabaseClient } from "./supabaseClient";
import { fetchSeasonStats } from "./seasonData";
import { buildFeedGames, type FeedGame } from "./feedBuilder";
import type { Game, League, Player, PlayerSeasonLine, Season, StandingsRow, Team, TeamSeasonLine } from "@courtstats/shared";

export interface RosterRow {
  playerId: string;
  jersey: string;
  player: Player;
  /** Null until the player has appeared in a finished game. */
  line: PlayerSeasonLine | null;
}

export interface UpcomingGame {
  gameId: string;
  scheduledAt: string;
  courtLabel: string | null;
  isHome: boolean;
  opponent: Pick<Team, "id" | "name" | "short_name" | "logo_url">;
}

export interface TeamPageData {
  team: Team;
  league: Pick<League, "id" | "name" | "slug" | "logo_url">;
  season: Pick<Season, "id" | "name">;
  standing: StandingsRow | null;
  /** 1-based place in the standings, or null if the team hasn't played. */
  place: number | null;
  teamLine: TeamSeasonLine | null;
  roster: RosterRow[];
  settings: Awaited<ReturnType<typeof fetchSeasonStats>>["settings"];
  /** Live and finished games, newest first. */
  games: FeedGame[];
  upcoming: UpcomingGame[];
}

/** Everything the team page shows: the roster with each player's season stats, the team's record and averages, and its games. */
export async function fetchTeamPage(teamId: string): Promise<TeamPageData | null> {
  const supabase = createSupabaseClient();

  const { data: team } = await supabase.from("team").select("*").eq("id", teamId).maybeSingle();
  if (!team) return null;

  const { data: season } = await supabase.from("season").select("*").eq("id", team.season_id).maybeSingle();
  if (!season) return null;
  const { data: league } = await supabase.from("league").select("id, name, slug, logo_url, status").eq("id", season.league_id).maybeSingle();
  if (!league || league.status === "archived") return null;

  const [stats, { data: rosterEntries }, { data: gameRows }, { data: seasonTeams }] = await Promise.all([
    fetchSeasonStats(season.id),
    supabase.from("roster_entry").select("player_id, jersey_number").eq("team_id", teamId),
    supabase
      .from("game")
      .select("*")
      .eq("season_id", season.id)
      .or(`home_team_id.eq.${teamId},away_team_id.eq.${teamId}`)
      .order("scheduled_at", { ascending: false }),
    supabase.from("team").select("id, name, short_name, logo_url").eq("season_id", season.id),
  ]);

  const linesByPlayer = new Map(stats.players.map((p) => [p.playerId, p]));
  const roster: RosterRow[] = (rosterEntries ?? [])
    .map((r) => {
      const player = stats.playersById[r.player_id];
      return player ? { playerId: r.player_id as string, jersey: r.jersey_number as string, player, line: linesByPlayer.get(r.player_id) ?? null } : null;
    })
    .filter((r): r is RosterRow => r !== null);

  const allGames = (gameRows ?? []) as Game[];
  const teamsById = new Map((seasonTeams ?? []).map((t) => [t.id, t]));
  const upcoming: UpcomingGame[] = allGames
    .filter((g) => g.status === "scheduled")
    .sort((a, b) => (a.scheduled_at < b.scheduled_at ? -1 : 1))
    .map((g) => {
      const isHome = g.home_team_id === teamId;
      const opponentId = isHome ? g.away_team_id : g.home_team_id;
      return {
        gameId: g.id,
        scheduledAt: g.scheduled_at,
        courtLabel: g.court_label,
        isHome,
        opponent: teamsById.get(opponentId) ?? { id: opponentId, name: "Opponent", short_name: "OPP", logo_url: null },
      };
    });

  const games = (await buildFeedGames(allGames.filter((g) => g.status !== "scheduled"))).map((b) => b.feed);

  const standingIndex = stats.standings.findIndex((s) => s.teamId === teamId);

  return {
    team: team as Team,
    league: { id: league.id, name: league.name, slug: league.slug, logo_url: league.logo_url },
    season: { id: season.id, name: season.name },
    standing: standingIndex >= 0 ? stats.standings[standingIndex] : null,
    place: standingIndex >= 0 ? standingIndex + 1 : null,
    teamLine: stats.teamStats.find((t) => t.teamId === teamId) ?? null,
    settings: stats.settings,
    roster,
    games,
    upcoming,
  };
}
