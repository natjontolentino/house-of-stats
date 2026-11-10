import Link from "next/link";
import { notFound } from "next/navigation";
import { displayPlayerName } from "@courtstats/shared";
import { fetchTeamPage } from "../../../lib/teamPage";
import { PLAYER_COLUMNS, sortRows } from "../../../lib/seasonColumns";
import { formatPhTime } from "../../../lib/time";
import { PlayerAvatar } from "../../../components/PlayerAvatar";
import { TeamLogo } from "../../../components/TeamLogo";

export const dynamic = "force-dynamic";

function pct(value: number | null): string {
  return value === null ? "-" : `${Math.round(value * 100)}%`;
}

function Tile({ label, value }: { label: string; value: string }) {
  return (
    <div className="stat-tile">
      <div className="stat-tile__value">{value}</div>
      <div className="stat-tile__label">{label}</div>
    </div>
  );
}

function signed(v: number): string {
  return v > 0 ? `+${v.toFixed(1)}` : v.toFixed(1);
}

const dayOnly = (iso: string) => formatPhTime(iso).replace(/ \d+:\d+ [AP]M PHT$/, "");

export async function generateMetadata({ params }: { params: { teamId: string } }) {
  const data = await fetchTeamPage(params.teamId);
  return { title: data ? `${data.team.name} · House of Stats` : "Team · House of Stats" };
}

export default async function TeamPage({ params, searchParams }: { params: { teamId: string }; searchParams: { sort?: string } }) {
  const data = await fetchTeamPage(params.teamId);
  if (!data) notFound();

  const { team, league, season, standing, place, teamLine, settings, roster, games, upcoming } = data;
  const sortKey = PLAYER_COLUMNS.some((c) => c.key === searchParams.sort) ? searchParams.sort! : "pts";

  // Players with stats are ranked by the chosen column; players yet to play follow, in jersey order.
  const withStats = roster.filter((r) => r.line);
  const sorted = sortRows(
    withStats.map((r) => r.line!),
    PLAYER_COLUMNS,
    sortKey,
    "pts",
  ).map((line) => withStats.find((r) => r.playerId === line.playerId)!);
  const notPlayed = roster.filter((r) => !r.line).sort((a, b) => a.jersey.localeCompare(b.jersey, undefined, { numeric: true }));
  const rows = [...sorted, ...notPlayed];

  return (
    <main className="page">
      <header className="card player-hero">
        {team.logo_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={team.logo_url} alt="" style={{ width: 88, height: 88, objectFit: "contain", flexShrink: 0 }} />
        ) : (
          <span className="team-badge team-badge--text" style={{ width: 88, height: 88, fontSize: 24 }} aria-hidden="true">
            {team.short_name}
          </span>
        )}
        <div style={{ minWidth: 0 }}>
          <h1 className="player-hero__name">{team.name}</h1>
          <p className="player-hero__sub">
            <Link href={`/leagues/${league.slug}`}>{league.name}</Link> · {season.name}
            {standing && place ? ` · ${place}${ordinal(place)} place` : ""}
          </p>
        </div>
      </header>

      <section style={{ marginTop: 22 }}>
        <h2 className="section-title">Season</h2>
        {standing && teamLine ? (
          <div className="stat-tiles">
            <Tile label="RECORD" value={`${standing.wins}-${standing.losses}`} />
            <Tile label="PTS" value={teamLine.pointsPerGame.toFixed(1)} />
            <Tile label="OPP" value={teamLine.pointsAgainstPerGame.toFixed(1)} />
            <Tile label="DIFF" value={signed(teamLine.differentialPerGame)} />
            <Tile label="REB" value={teamLine.reboundsPerGame.toFixed(1)} />
            <Tile label="AST" value={teamLine.assistsPerGame.toFixed(1)} />
            <Tile label="FG%" value={pct(teamLine.fieldGoalPct)} />
            <Tile label="3P%" value={pct(teamLine.threePointPct)} />
            <Tile label="EFF" value={teamLine.efficiencyPerGame.toFixed(1)} />
          </div>
        ) : (
          <p className="card" style={{ padding: 16, color: "var(--muted)" }}>
            No finished games yet — the team&apos;s record and averages appear after its first final.
          </p>
        )}
      </section>

      <section style={{ marginTop: 26 }}>
        <h2 className="section-title">Roster</h2>
        {rows.length === 0 ? (
          <p className="card" style={{ padding: 16, color: "var(--muted)" }}>
            No players on this roster yet.
          </p>
        ) : (
          <>
            <div className="card" style={{ overflowX: "auto", padding: "4px 4px" }}>
              <table>
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Player</th>
                    {PLAYER_COLUMNS.map((c) => (
                      <th key={c.key}>
                        <Link
                          href={`/teams/${team.id}?sort=${c.key}`}
                          style={{ color: "inherit", fontWeight: c.key === sortKey ? 800 : undefined }}
                        >
                          {c.label}
                          {c.key === sortKey ? " ▾" : ""}
                        </Link>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.playerId} style={{ opacity: r.line ? 1 : 0.6 }}>
                      <td>{r.jersey}</td>
                      <td style={{ fontWeight: 700, whiteSpace: "nowrap" }}>
                        <Link
                          href={`/players/${r.playerId}`}
                          style={{ display: "inline-flex", alignItems: "center", gap: 8, color: "inherit", textDecoration: "none" }}
                        >
                          <PlayerAvatar name={r.player.full_name} photoUrl={r.player.photo_url} size={26} />
                          {displayPlayerName(r.player, settings)}
                        </Link>
                      </td>
                      {PLAYER_COLUMNS.map((c) => (
                        <td key={c.key}>{r.line ? c.format(r.line) : "-"}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "8px 2px 0" }}>
              Per-game averages from finished games. GP = games played, 3PM = season total. Click a column to sort. Players who haven&apos;t
              played yet are listed last.{" "}
              <Link href={`/leagues/${league.slug}/stats`}>League-wide stats →</Link>
            </p>
          </>
        )}
      </section>

      {upcoming.length > 0 && (
        <section style={{ marginTop: 26 }}>
          <h2 className="section-title">Upcoming</h2>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {upcoming.map((g) => (
              <Link
                key={g.gameId}
                href={`/games/${g.gameId}`}
                className="card"
                style={{ padding: "12px 16px", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, textDecoration: "none", color: "var(--text)" }}
              >
                <span style={{ display: "inline-flex", alignItems: "center", gap: 8, fontWeight: 700 }}>
                  {g.isHome ? "vs" : "@"} <TeamLogo url={g.opponent.logo_url} size={22} /> {g.opponent.name}
                </span>
                <span style={{ color: "var(--muted)", fontSize: 13 }}>
                  {formatPhTime(g.scheduledAt)}
                  {g.courtLabel ? ` · ${g.courtLabel}` : ""}
                </span>
              </Link>
            ))}
          </div>
        </section>
      )}

      {games.length > 0 && (
        <section style={{ marginTop: 26 }}>
          <h2 className="section-title">Results</h2>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {games.map((g) => {
              const isHome = g.home.id === team.id;
              const mine = isHome ? g.home : g.away;
              const theirs = isHome ? g.away : g.home;
              const live = g.status === "live";
              const won = mine.score > theirs.score;
              return (
                <Link
                  key={g.gameId}
                  href={`/games/${g.gameId}`}
                  className="card"
                  style={{ padding: "12px 16px", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, textDecoration: "none", color: "var(--text)" }}
                >
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 8, fontWeight: 700 }}>
                    {isHome ? "vs" : "@"} <TeamLogo url={theirs.logoUrl} size={22} /> {theirs.name}
                  </span>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 10, fontSize: 14 }}>
                    <span style={{ color: "var(--muted)", fontSize: 12.5 }}>{dayOnly(g.playedAt)}</span>
                    {live ? (
                      <span style={{ color: "var(--accent-dark)", fontWeight: 800 }}>LIVE</span>
                    ) : (
                      <strong style={{ color: won ? "var(--green)" : mine.score === theirs.score ? "var(--muted)" : "var(--red)" }}>
                        {won ? "W" : mine.score === theirs.score ? "T" : "L"}
                      </strong>
                    )}
                    <strong style={{ fontVariantNumeric: "tabular-nums" }}>
                      {mine.score}–{theirs.score}
                    </strong>
                  </span>
                </Link>
              );
            })}
          </div>
        </section>
      )}
    </main>
  );
}

function ordinal(n: number): string {
  const v = n % 100;
  if (v >= 11 && v <= 13) return "th";
  return ["th", "st", "nd", "rd"][n % 10] ?? "th";
}
