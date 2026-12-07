import type { GameBundle } from "./gameData";
import { formatPhDate, formatPhTime } from "./time";
import { avatarColor, initialsOf } from "./avatar";
import type { LiveGameState } from "@courtstats/shared";
import {
  computeScoreByPeriod,
  computeTeamTotalsFromPlayers,
  selectPlayerOfGame,
  computeTeamLeaders,
  type GameLeader,
  type LeaderCategory,
  filterVoidedEvents,
  displayPlayerName,
  msToMinutesDisplay,
} from "@courtstats/shared";

function playerName(bundle: GameBundle, playerId: string): string {
  const player = bundle.players[playerId];
  return player ? displayPlayerName(player, bundle.settings) : "?";
}

function esc(value: unknown): string {
  const map: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  return String(value ?? "").replace(/[&<>"']/g, (c) => map[c]);
}

/** Inline team logo for the export HTML; drops itself if the image fails to load rather than leaving a broken-image icon. */
function logoImg(url: string | null, px: number, extraStyle = ""): string {
  if (!url) return "";
  return `<img src="${esc(url)}" alt="" width="${px}" height="${px}" onerror="this.remove()" style="object-fit:contain;vertical-align:middle;${extraStyle}" />`;
}

function cellStyle(header = false): string {
  return `border:1px solid #ccc;padding:3px 8px;text-align:center;font-weight:${header ? 700 : 400};font-size:${header ? 10 : 12}px;text-transform:${header ? "uppercase" : "none"};`;
}

/** The scoresheet's team-totals row: bold, shaded and ruled off so it reads as the tally, not another player. */
const totalsCellStyle =
  "border:1px solid #999;border-top:2px solid #222;padding:3px 8px;text-align:center;font-weight:700;font-size:12px;background:#e9ecf2;";

function shotTotalCell(made: number, attempted: number): string {
  const pct = attempted > 0 ? `<div style="font-size:10px;font-weight:400;color:#444">${Math.round((made / attempted) * 100)}%</div>` : "";
  return `<td style="${totalsCellStyle}">${made}/${attempted}${pct}</td>`;
}

function winningTeamId(liveState: LiveGameState, bundle: GameBundle): string | null {
  if (liveState.home.score === liveState.away.score) return null;
  return liveState.home.score > liveState.away.score ? bundle.game.home_team_id : bundle.game.away_team_id;
}

/**
 * Player of the game is only meaningful once the game is actually decided —
 * not just started. A still-live game's leader can (and often does) change
 * by the final buzzer, and "restrict to the winning team" (spec 9.1) has no
 * winner to restrict to yet. Confirmed via testing: the JPEG export was
 * showing a "Player of the game" mid-Period-1, which the live website page
 * already correctly avoids (it gates on gameStatus === "finalized").
 */
function playerOfGame(bundle: GameBundle, liveState: LiveGameState) {
  if (bundle.game.status !== "finalized") return null;
  return selectPlayerOfGame(
    Object.values(liveState.players).map((p) => ({
      playerId: p.playerId,
      teamId: p.teamId,
      efficiency: p.efficiency,
      points: p.points,
      reboundsTotal: p.reboundsTotal,
      assists: p.assists,
    })),
    { winningTeamId: winningTeamId(liveState, bundle), restrictToWinningTeam: bundle.settings.player_of_game_limited_to_winners },
  );
}

/** Per-game PDF scoresheet — spec 12.1. */
export function renderScoresheetHtml(bundle: GameBundle, liveState: LiveGameState): string {
  const periods = computeScoreByPeriod(filterVoidedEvents(bundle.events), bundle.game.home_team_id, bundle.game.away_team_id);
  const homeTotals = computeTeamTotalsFromPlayers(bundle.game.home_team_id, liveState.players, liveState.teams[bundle.game.home_team_id]);
  const awayTotals = computeTeamTotalsFromPlayers(bundle.game.away_team_id, liveState.players, liveState.teams[bundle.game.away_team_id]);
  const pog = playerOfGame(bundle, liveState);

  const teamSection = (
    teamId: string,
    teamName: string,
    logoUrl: string | null,
    totals: ReturnType<typeof computeTeamTotalsFromPlayers>,
  ) => {
    const ids = bundle.rosterByTeam[teamId] ?? [];
    const headers = ["#", "Player", "PTS", "2PT", "3PT", "FT", "REB", "AST", "STL", "BLK", "TO", "PF", "EFF", "MIN"];
    const teamEfficiency = ids.reduce((sum, pid) => sum + (liveState.players[pid]?.efficiency ?? 0), 0);
    const rows = ids
      .map((pid) => {
        const p = liveState.players[pid];
        const player = bundle.players[pid];
        if (!p || !player) return "";
        return `<tr>
          <td style="${cellStyle()}">${esc(bundle.jerseyByPlayer[pid])}</td>
          <td style="${cellStyle()};text-align:left">${esc(playerName(bundle, pid))}</td>
          <td style="${cellStyle()}">${p.points}</td>
          <td style="${cellStyle()}">${p.twoPointMade}/${p.twoPointAttempted}</td>
          <td style="${cellStyle()}">${p.threePointMade}/${p.threePointAttempted}</td>
          <td style="${cellStyle()}">${p.ftMade}/${p.ftAttempted}</td>
          <td style="${cellStyle()}">${p.reboundsTotal}</td>
          <td style="${cellStyle()}">${p.assists}</td>
          <td style="${cellStyle()}">${p.steals}</td>
          <td style="${cellStyle()}">${p.blocks}</td>
          <td style="${cellStyle()}">${p.turnovers}</td>
          <td style="${cellStyle()}">${p.personalFouls}</td>
          <td style="${cellStyle()}">${p.efficiency}</td>
          <td style="${cellStyle()}">${p.minutesMs !== null ? msToMinutesDisplay(p.minutesMs) : "-"}</td>
        </tr>`;
      })
      .join("");

    return `<table style="width:100%;border-collapse:collapse;margin-top:8px">
      <caption style="text-align:left;font-weight:700;padding:4px 0">${logoImg(logoUrl, 20, "margin-right:6px;")}${esc(teamName)}</caption>
      <thead><tr>${headers.map((h) => `<th style="${cellStyle(true)}">${h}</th>`).join("")}</tr></thead>
      <tbody>
        ${rows}
        <tr>
          <td style="${totalsCellStyle}"></td>
          <td style="${totalsCellStyle};text-align:left">TEAM TOTALS</td>
          <td style="${totalsCellStyle}">${totals.points}</td>
          ${shotTotalCell(totals.fieldGoalMade - totals.threePointMade, totals.fieldGoalAttempted - totals.threePointAttempted)}
          ${shotTotalCell(totals.threePointMade, totals.threePointAttempted)}
          ${shotTotalCell(totals.ftMade, totals.ftAttempted)}
          <td style="${totalsCellStyle}">${totals.reboundsOffensive + totals.reboundsDefensive}</td>
          <td style="${totalsCellStyle}">${totals.assists}</td>
          <td style="${totalsCellStyle}">${totals.steals}</td>
          <td style="${totalsCellStyle}">${totals.blocks}</td>
          <td style="${totalsCellStyle}">${totals.turnovers}</td>
          <td style="${totalsCellStyle}">${totals.personalFouls}</td>
          <td style="${totalsCellStyle}">${teamEfficiency}</td>
          <td style="${totalsCellStyle}"></td>
        </tr>
      </tbody>
    </table>`;
  };

  const periodHeaderCells = periods.map((p) => `<th style="${cellStyle(true)}">Q${p.period}</th>`).join("");
  const awayPeriodCells = periods.map((p) => `<td style="${cellStyle()}">${p.awayPoints}</td>`).join("");
  const homePeriodCells = periods.map((p) => `<td style="${cellStyle()}">${p.homePoints}</td>`).join("");

  const signatureBlock = bundle.settings.signature_capture_at_finalize
    ? `<div style="margin-top:32px;display:flex;justify-content:space-between">
        <div style="border-top:1px solid #333;width:180px;padding-top:4px">Home coach</div>
        <div style="border-top:1px solid #333;width:180px;padding-top:4px">Away coach</div>
        <div style="border-top:1px solid #333;width:180px;padding-top:4px">Referee</div>
      </div>`
    : "";

  return `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <style>body { font-family: Arial, sans-serif; font-size: 12px; color: #111; padding: 18px; }</style>
  </head>
  <body>
    <h1 style="font-size:18px;margin-bottom:0">${esc(bundle.awayTeam.name)} @ ${esc(bundle.homeTeam.name)}</h1>
    <p style="color:#555;margin-top:4px">${esc(formatPhTime(bundle.game.scheduled_at))} · ${esc(bundle.game.court_label ?? "")}</p>

    <table style="width:100%;border-collapse:collapse;margin-top:12px">
      <thead><tr><th style="${cellStyle(true)}">Team</th>${periodHeaderCells}<th style="${cellStyle(true)}">Final</th></tr></thead>
      <tbody>
        <tr>
          <td style="${cellStyle()};text-align:left">${logoImg(bundle.awayTeam.logo_url, 16, "margin-right:6px;")}${esc(bundle.awayTeam.short_name)}</td>
          ${awayPeriodCells}
          <td style="${cellStyle()};font-weight:700">${liveState.away.score}</td>
        </tr>
        <tr>
          <td style="${cellStyle()};text-align:left">${logoImg(bundle.homeTeam.logo_url, 16, "margin-right:6px;")}${esc(bundle.homeTeam.short_name)}</td>
          ${homePeriodCells}
          <td style="${cellStyle()};font-weight:700">${liveState.home.score}</td>
        </tr>
      </tbody>
    </table>

    <p style="margin-top:12px;font-size:12px">
      Team fouls: ${esc(bundle.awayTeam.short_name)} ${liveState.away.teamFoulCount} · ${esc(bundle.homeTeam.short_name)} ${liveState.home.teamFoulCount}
    </p>
    <p style="font-size:12px">
      Timeouts used: ${esc(bundle.awayTeam.short_name)} ${liveState.away.timeoutBoxes.filter((b) => b.status === "used").length}
      (${liveState.away.timeoutBoxes.filter((b) => b.status === "expired").length} expired) ·
      ${esc(bundle.homeTeam.short_name)} ${liveState.home.timeoutBoxes.filter((b) => b.status === "used").length}
      (${liveState.home.timeoutBoxes.filter((b) => b.status === "expired").length} expired)
    </p>

    ${teamSection(bundle.game.away_team_id, bundle.awayTeam.name, bundle.awayTeam.logo_url, awayTotals)}
    ${teamSection(bundle.game.home_team_id, bundle.homeTeam.name, bundle.homeTeam.logo_url, homeTotals)}

    ${pog ? `<p style="margin-top:16px;font-weight:700">Player of the game: ${esc(playerName(bundle, pog.playerId))}</p>` : ""}
    ${signatureBlock}
  </body>
</html>`;
}

const LEADER_ROWS: Array<{ category: LeaderCategory; label: string }> = [
  { category: "points", label: "Points" },
  { category: "rebounds", label: "Rebounds" },
  { category: "assists", label: "Assists" },
  { category: "steals", label: "Steals" },
  { category: "blocks", label: "Blocks" },
  { category: "fieldGoalPct", label: "FG%" },
  { category: "threePointMade", label: "3PT made" },
];

const GRAPHIC_ACCENT = "#d75a2c";

function leaderStat(category: LeaderCategory, leader: GameLeader): string {
  if (category === "fieldGoalPct") {
    return `${(leader.value * 100).toFixed(1)}% (${leader.made}/${leader.attempted})`;
  }
  return String(leader.value);
}

/**
 * A square photo box for a player. The initials (on the player's own colour)
 * sit underneath and the photo covers them, so a missing or failed photo
 * simply leaves the initials showing rather than a broken image.
 */
function photoBox(name: string, photoUrl: string | null | undefined, size: number): string {
  const photo = photoUrl
    ? `<img src="${esc(photoUrl)}" alt="" onerror="this.remove()" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover" />`
    : "";
  return `<div style="position:relative;flex:none;width:${size}px;height:${size}px;border-radius:14px;overflow:hidden;background:${avatarColor(name)};border:2px solid rgba(255,255,255,0.35);box-shadow:0 6px 16px rgba(0,0,0,0.35);display:flex;align-items:center;justify-content:center;font-size:${Math.round(size * 0.38)}px;font-weight:800;color:white">${esc(initialsOf(name))}${photo}</div>`;
}

/** A team's logo in a round badge, or its short name when it has no logo (or the logo fails to load). */
function teamBadge(team: { short_name: string; logo_url: string | null }, size: number): string {
  const logo = team.logo_url
    ? `<img src="${esc(team.logo_url)}" alt="" onerror="this.remove()" style="position:absolute;inset:0;width:100%;height:100%;object-fit:contain;background:#fff;padding:${Math.round(size * 0.1)}px;box-sizing:border-box" />`
    : "";
  return `<div style="position:relative;width:${size}px;height:${size}px;border-radius:50%;overflow:hidden;background:linear-gradient(145deg,#34345a,#22223a);border:2px solid rgba(255,255,255,0.22);display:flex;align-items:center;justify-content:center;font-size:${Math.round(size * 0.27)}px;font-weight:800;letter-spacing:1px;color:white;margin:0 auto">${esc(team.short_name)}${logo}</div>`;
}

/** The league's logo, or both logos side by side when it has a second, each on its own light plate so any artwork reads on the dark background. */
function leagueLogoPlates(urls: Array<string | null | undefined>, size: number): string {
  return urls
    .filter((u): u is string => !!u)
    .map(
      (url) =>
        `<div style="flex:none;width:${size}px;height:${size}px;border-radius:16px;background:rgba(255,255,255,0.95);box-shadow:0 6px 18px rgba(0,0,0,0.35);display:flex;align-items:center;justify-content:center;overflow:hidden"><img src="${esc(url)}" alt="" onerror="this.parentElement.remove()" style="width:100%;height:100%;object-fit:contain;padding:7px;box-sizing:border-box" /></div>`,
    )
    .join("");
}

/** One team's leader in one category: a photo box beside the name and number, mirrored so the photos sit on the outer edges. Empty when there is no leader. */
function leaderCell(bundle: GameBundle, category: LeaderCategory, leader: GameLeader | null, side: "away" | "home"): string {
  const align = side === "away" ? "left" : "right";
  if (!leader) return `<div></div>`;
  const player = bundle.players[leader.playerId];
  const photo = photoBox(player?.full_name ?? "?", player?.photo_url, 54);
  const text = `<div style="min-width:0;flex:1;text-align:${align}">
      <div style="font-size:22px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(playerName(bundle, leader.playerId))}</div>
      <div style="font-size:35px;font-weight:800;line-height:1.1;font-variant-numeric:tabular-nums">${esc(leaderStat(category, leader))}</div>
    </div>`;
  return `<div style="display:flex;align-items:center;gap:14px;min-width:0">${side === "away" ? photo + text : text + photo}</div>`;
}

/** Shareable JPEG graphic — spec 12.2. Final score plus each team's game leaders (with photos), sized for social media. */
export function renderGraphicHtml(bundle: GameBundle, liveState: LiveGameState): string {
  const players = Object.values(liveState.players);
  const awayLeaders = computeTeamLeaders(players, bundle.game.away_team_id);
  const homeLeaders = computeTeamLeaders(players, bundle.game.home_team_id);

  const live = bundle.game.status === "in_progress";
  const statusLabel =
    bundle.game.status === "finalized" ? "Final" : live ? `Live — Period ${liveState.currentPeriod}` : "Scheduled";

  const awayScore = liveState.away.score;
  const homeScore = liveState.home.score;
  const finished = bundle.game.status === "finalized";
  const awayWon = finished && awayScore > homeScore;
  const homeWon = finished && homeScore > awayScore;

  const columns = "grid-template-columns:1fr 168px 1fr;column-gap:20px;";

  const teamColumn = (team: GameBundle["homeTeam"], score: number, dim: boolean, won: boolean) => `<div style="text-align:center;min-width:0;opacity:${dim ? 0.55 : 1}">
      ${teamBadge(team, 58)}
      <div style="font-size:26px;font-weight:700;margin-top:8px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(team.name)}</div>
      <div style="font-size:88px;font-weight:800;line-height:1;font-variant-numeric:tabular-nums">${score}</div>
      <div style="height:5px;width:${won ? 64 : 0}px;margin:6px auto 0;border-radius:3px;background:${GRAPHIC_ACCENT}"></div>
    </div>`;

  const rows = LEADER_ROWS.map(
    ({ category, label }) => `<div style="display:grid;${columns}align-items:center;padding:4px 14px;border-radius:16px;background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.07)">
      ${leaderCell(bundle, category, awayLeaders[category], "away")}
      <div style="text-align:center"><span style="display:inline-block;padding:7px 14px;border-radius:999px;background:rgba(215,90,44,0.2);border:1px solid rgba(215,90,44,0.5);color:#ffa27a;font-size:15px;font-weight:800;letter-spacing:1.5px;text-transform:uppercase">${esc(label)}</span></div>
      ${leaderCell(bundle, category, homeLeaders[category], "home")}
    </div>`,
  ).join("");

  return `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <style>body { margin: 0; font-family: Arial, sans-serif; }</style>
  </head>
  <body>
    <div style="position:relative;width:1080px;height:1080px;overflow:hidden;background:linear-gradient(150deg,#1a1a2e 0%,#16213e 55%,#12121f 100%);color:white;box-sizing:border-box">
      <div style="position:absolute;right:-200px;top:-220px;width:620px;height:620px;border-radius:50%;background:radial-gradient(circle,rgba(215,90,44,0.42),rgba(215,90,44,0) 66%)"></div>
      <div style="position:absolute;left:-220px;bottom:-240px;width:560px;height:560px;border-radius:50%;background:radial-gradient(circle,rgba(58,123,213,0.22),rgba(58,123,213,0) 68%)"></div>
      <div style="position:absolute;left:50%;top:330px;width:700px;height:700px;margin-left:-350px;border:3px solid rgba(255,255,255,0.045);border-radius:50%"></div>
      <div style="position:absolute;left:0;right:0;top:680px;height:3px;background:rgba(255,255,255,0.04)"></div>

      <div style="position:relative;display:flex;flex-direction:column;height:100%;padding:34px 52px 28px;box-sizing:border-box">
        <div style="display:flex;align-items:center;justify-content:center;gap:16px">
          ${leagueLogoPlates([bundle.league.logo_url, bundle.settings.secondary_logo_url], 60)}
          <div style="font-size:38px;font-weight:800;letter-spacing:0.5px">${esc(bundle.league.name)}</div>
        </div>
        <div style="display:flex;align-items:center;justify-content:center;gap:16px;margin-top:10px">
          <span style="display:inline-block;padding:5px 20px;border-radius:999px;background:${live ? "rgba(240,70,70,0.22)" : "rgba(255,255,255,0.1)"};color:${live ? "#ff8a8a" : "rgba(255,255,255,0.85)"};font-size:20px;font-weight:800;letter-spacing:4px;text-transform:uppercase">${esc(statusLabel)}</span>
          <span style="font-size:22px;font-weight:700;letter-spacing:1px;color:rgba(255,255,255,0.85)">${esc(formatPhDate(bundle.game.scheduled_at))}</span>
        </div>

        <div style="margin-top:16px;padding:16px 26px 12px;border-radius:24px;background:linear-gradient(160deg,rgba(255,255,255,0.11),rgba(255,255,255,0.03));border:1px solid rgba(255,255,255,0.16);box-shadow:0 18px 40px rgba(0,0,0,0.35)">
          <div style="display:grid;grid-template-columns:1fr 90px 1fr;align-items:start">
            ${teamColumn(bundle.awayTeam, awayScore, homeWon, awayWon)}
            <div style="text-align:center;font-size:46px;color:rgba(255,255,255,0.35);padding-top:104px">–</div>
            ${teamColumn(bundle.homeTeam, homeScore, awayWon, homeWon)}
          </div>
        </div>

        <div style="display:flex;align-items:center;gap:16px;margin:16px 0 10px">
          <div style="flex:1;height:1px;background:rgba(255,255,255,0.2)"></div>
          <div style="font-size:16px;font-weight:800;letter-spacing:5px;color:#ffa27a">GAME LEADERS</div>
          <div style="flex:1;height:1px;background:rgba(255,255,255,0.2)"></div>
        </div>

        <div style="display:flex;flex-direction:column;gap:6px">${rows}</div>

        <div style="margin-top:auto;padding-top:8px;text-align:center;font-size:14px;font-weight:700;letter-spacing:6px;color:rgba(255,255,255,0.4)">HOUSE OF STATS</div>
      </div>
    </div>
  </body>
</html>`;
}
