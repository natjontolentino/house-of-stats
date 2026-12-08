import { resolveLeagueSettings } from "@courtstats/shared";
import type { CachedGameBundle } from "../db/localDb";
import { PRACTICE_GAME_ID_PREFIX } from "../state/practiceMode";

/**
 * A fixed, fully built-in demo schedule for showing the tracker to a league
 * without touching real data. Everything here lives in the app: it needs no
 * connection, and a demo game is a practice game (the id starts with
 * "practice-"), so it is never synced and never exists on the server or the
 * website. The teams, players and games are made up.
 */
export const DEMO_GAME_ID_PREFIX = `${PRACTICE_GAME_ID_PREFIX}demo-`;

export function isDemoGameId(gameId: string): boolean {
  return gameId.startsWith(DEMO_GAME_ID_PREFIX);
}

interface DemoTeam {
  id: string;
  name: string;
  short: string;
  /** [jersey, full name, nickname] */
  players: Array<[string, string, string]>;
}

const TEAMS: DemoTeam[] = [
  {
    id: "demo-team-hawks",
    name: "Demo Hawks",
    short: "DHWK",
    players: [
      ["4", "Marco Villanueva", "Marco"],
      ["7", "Jun Dela Cruz", "Jun"],
      ["9", "Paolo Reyes", "Paolo"],
      ["10", "Kenneth Santos", "Kenneth"],
      ["11", "Rico Bautista", "Rico"],
      ["14", "Allan Mercado", "Allan"],
      ["21", "Dennis Aquino", "Dennis"],
      ["23", "Joel Navarro", "Joel"],
      ["32", "Mark Salazar", "Mark"],
      ["45", "Gabriel Ramos", "Gabby"],
    ],
  },
  {
    id: "demo-team-comets",
    name: "Demo Comets",
    short: "DCMT",
    players: [
      ["3", "Ian Castillo", "Ian"],
      ["5", "Jerome Pascual", "Jerome"],
      ["8", "Carlo Domingo", "Carlo"],
      ["12", "Nathan Flores", "Nathan"],
      ["15", "Patrick Lim", "Patrick"],
      ["17", "Vince Tolentino", "Vince"],
      ["20", "Rafael Cruz", "Rafa"],
      ["24", "Elmer Garcia", "Elmer"],
      ["30", "Bryan Soriano", "Bryan"],
      ["41", "Chris Mendoza", "Chris"],
    ],
  },
  {
    id: "demo-team-tigers",
    name: "Demo Tigers",
    short: "DTGR",
    players: [
      ["1", "Aaron Delos Santos", "Aaron"],
      ["6", "Felix Ocampo", "Felix"],
      ["10", "Harold Enriquez", "Harold"],
      ["13", "Lance Aguilar", "Lance"],
      ["16", "Oliver Padilla", "Oliver"],
      ["19", "Sean Manalo", "Sean"],
      ["22", "Tomas Valdez", "Tomas"],
      ["25", "Wilson Ignacio", "Wilson"],
      ["33", "Edwin Roque", "Edwin"],
      ["50", "Danilo Cabrera", "Danny"],
    ],
  },
  {
    id: "demo-team-wolves",
    name: "Demo Wolves",
    short: "DWLV",
    players: [
      ["2", "Adrian Bacani", "Adrian"],
      ["5", "Benjie Torres", "Benjie"],
      ["8", "Cedric Yap", "Cedric"],
      ["11", "Dave Magno", "Dave"],
      ["14", "Eric Salvador", "Eric"],
      ["18", "Francis Uy", "Francis"],
      ["21", "George Pineda", "George"],
      ["27", "Hans Robles", "Hans"],
      ["34", "Jason Corpuz", "Jason"],
      ["44", "Kevin Abad", "Kevin"],
    ],
  },
];

function team(id: string): DemoTeam {
  return TEAMS.find((t) => t.id === id)!;
}

export interface DemoGame {
  id: string;
  homeId: string;
  awayId: string;
  courtLabel: string;
  /** Local time of day, and how many days from today. */
  hour: number;
  minute: number;
  dayOffset: number;
}

export const DEMO_GAMES: DemoGame[] = [
  { id: `${DEMO_GAME_ID_PREFIX}1`, homeId: "demo-team-hawks", awayId: "demo-team-comets", courtLabel: "Demo Court 1", hour: 18, minute: 0, dayOffset: 0 },
  { id: `${DEMO_GAME_ID_PREFIX}2`, homeId: "demo-team-tigers", awayId: "demo-team-wolves", courtLabel: "Demo Court 1", hour: 19, minute: 20, dayOffset: 0 },
  { id: `${DEMO_GAME_ID_PREFIX}3`, homeId: "demo-team-comets", awayId: "demo-team-tigers", courtLabel: "Demo Court 2", hour: 20, minute: 40, dayOffset: 0 },
  { id: `${DEMO_GAME_ID_PREFIX}4`, homeId: "demo-team-wolves", awayId: "demo-team-hawks", courtLabel: "Demo Court 2", hour: 18, minute: 0, dayOffset: 1 },
];

export function demoScheduledAt(game: DemoGame): Date {
  const d = new Date();
  d.setDate(d.getDate() + game.dayOffset);
  d.setHours(game.hour, game.minute, 0, 0);
  return d;
}

/** The list-row view of every demo game, the same shape the real schedule uses. */
export function demoListItems() {
  return DEMO_GAMES.map((g) => ({
    id: g.id,
    scheduled_at: demoScheduledAt(g).toISOString(),
    court_label: g.courtLabel,
    home_name: team(g.homeId).name,
    away_name: team(g.awayId).name,
  }));
}

/** A complete, offline game bundle for a demo game: a running clock, FIBA defaults, and two made-up rosters. */
export function buildDemoBundle(gameId: string): CachedGameBundle | null {
  const demo = DEMO_GAMES.find((g) => g.id === gameId);
  if (!demo) return null;

  const home = team(demo.homeId);
  const away = team(demo.awayId);
  const players: Record<string, unknown> = {};
  const rosterByTeam: Record<string, string[]> = { [home.id]: [], [away.id]: [] };
  const jerseyByPlayer: Record<string, string> = {};

  for (const t of [home, away]) {
    t.players.forEach(([jersey, fullName, nickname], i) => {
      const id = `${t.id}-p${i + 1}`;
      players[id] = { id, league_id: "demo-league", full_name: fullName, nickname, photo_url: null };
      rosterByTeam[t.id].push(id);
      jerseyByPlayer[id] = jersey;
    });
  }

  const teamRow = (t: DemoTeam) => ({ id: t.id, season_id: "demo-season", name: t.name, short_name: t.short, logo_url: null });

  return {
    game: {
      id: gameId,
      season_id: "demo-season",
      home_team_id: home.id,
      away_team_id: away.id,
      venue_id: null,
      court_label: demo.courtLabel,
      scheduled_at: demoScheduledAt(demo).toISOString(),
      status: "scheduled",
      locked_by_device_id: null,
      lock_expires_at: null,
      finalized_at: null,
      finalized_by: null,
    },
    homeTeam: teamRow(home),
    awayTeam: teamRow(away),
    players,
    rosterByTeam,
    jerseyByPlayer,
    settings: resolveLeagueSettings({ clock_mode: "tracker", period_length_minutes: 10 }),
  };
}
