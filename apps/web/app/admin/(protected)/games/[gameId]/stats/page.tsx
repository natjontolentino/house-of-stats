import Link from "next/link";
import { notFound } from "next/navigation";
import { fetchGameBundle } from "../../../../../../lib/gameData";
import {
  appearsInGame,
  computeLiveGameState,
  displayPlayerName,
  filterVoidedEvents,
  isCorrectionEvent,
  MAX_MISSES_PER_KIND,
  MAX_PLAYERS_PER_GAME,
  type GameEvent,
} from "@courtstats/shared";
import { addMissesAction, movePlayerStatsAction, undoCorrectionsAction, undoMoveAction } from "./actions";
import { ConfirmButton } from "../../../../../../components/admin/ConfirmButton";

export const dynamic = "force-dynamic";

const MESSAGES: Record<string, string> = {
  none: "Nothing to add — enter at least one number.",
  empty: "This game has no recorded plays to correct.",
  toomany: "That's too many at once. Add them in smaller batches.",
  failed: "The corrections couldn't be saved. Nothing was changed — please try again.",
  nothing: "There was nothing left to undo.",
  movepick: "Nothing was moved: choose who has the stats and who they belong to.",
  moveplayed: "Nothing was moved: that player already has plays in this game.",
  live: "A tracker phone is tracking this game right now. Close the game on the phone (or wait a few minutes), then try again.",
  limit: `Nothing was added: only ${MAX_PLAYERS_PER_GAME} players per team can play in a game, and that team is already full. Check that you picked the right player.`,
};

function pct(made: number, attempted: number): string {
  return attempted > 0 ? `${Math.round((made / attempted) * 100)}%` : "-";
}

const numberInput = { width: 64, padding: "6px 8px", borderRadius: 6, border: "1px solid var(--border-strong)", textAlign: "center" } as const;

/** Moves of one player's stats to another that haven't been undone. */
function activeMoves(events: GameEvent[]) {
  const voided = new Set(events.filter((e) => e.event_type === "event_voided").map((e) => (e.payload as { voids_client_uuid?: string }).voids_client_uuid));
  return events.filter((e) => e.event_type === "player_reassigned" && !voided.has(e.client_uuid));
}

/** Correction events grouped as "player · kind · how many", so a whole batch can be undone in one click. */
function groupCorrections(events: GameEvent[]) {
  const groups = new Map<string, { playerId: string; kind: "two" | "three" | "ft"; count: number }>();
  for (const e of filterVoidedEvents(events)) {
    if (!isCorrectionEvent(e) || !e.player_id) continue;
    const kind = e.event_type === "free_throw_missed" ? "ft" : (e.payload as { points?: number }).points === 3 ? "three" : "two";
    const key = `${e.player_id}:${kind}`;
    const g = groups.get(key) ?? { playerId: e.player_id, kind, count: 0 };
    g.count += 1;
    groups.set(key, g);
  }
  return [...groups.values()];
}

const KIND_LABEL = { two: "missed 2-pointers", three: "missed 3-pointers", ft: "missed free throws" } as const;

export default async function CorrectStatsPage({
  params,
  searchParams,
}: {
  params: { gameId: string };
  searchParams: { added?: string; undone?: string; moved?: string; moveundone?: string; error?: string };
}) {
  const bundle = await fetchGameBundle(params.gameId);
  if (!bundle) notFound();

  const liveState = computeLiveGameState({
    game: bundle.game,
    allEvents: bundle.events,
    rosterByTeam: bundle.rosterByTeam,
    settings: bundle.settings,
  });
  const corrections = groupCorrections(bundle.events);
  const played = filterVoidedEvents(bundle.events);
  const moves = activeMoves(bundle.events);
  const name = (id: string) => (bundle.players[id] ? displayPlayerName(bundle.players[id], bundle.settings) : "?");

  const teams = [
    { id: bundle.game.away_team_id, label: bundle.awayTeam.name, score: liveState.away.score },
    { id: bundle.game.home_team_id, label: bundle.homeTeam.name, score: liveState.home.score },
  ];

  return (
    <main className="page" style={{ maxWidth: 860 }}>
      <p style={{ margin: "4px 0 8px", fontSize: 13 }}>
        <Link href={`/admin/games/${bundle.game.id}`}>← Edit game</Link>
      </p>
      <h1 style={{ fontSize: 22, margin: "0 0 6px" }}>Correct stats</h1>
      <p style={{ margin: "0 0 16px", color: "var(--muted)", fontSize: 14 }}>
        {bundle.awayTeam.name} {liveState.away.score} – {liveState.home.score} {bundle.homeTeam.name}
      </p>

      {searchParams.added && (
        <p role="status" className="card" style={{ padding: "10px 14px", marginBottom: 14, color: "var(--green)", fontWeight: 600 }}>
          Added {searchParams.added} missed {searchParams.added === "1" ? "shot" : "shots"}. The box score, season stats and leaderboards now include them.
        </p>
      )}
      {searchParams.undone && (
        <p role="status" className="card" style={{ padding: "10px 14px", marginBottom: 14, color: "var(--green)", fontWeight: 600 }}>
          Undid {searchParams.undone} correction{searchParams.undone === "1" ? "" : "s"}.
        </p>
      )}
      {(searchParams.moved || searchParams.moveundone) && (
        <p role="status" className="card" style={{ padding: "10px 14px", marginBottom: 14, color: "var(--green)", fontWeight: 600 }}>
          {searchParams.moved
            ? "Stats moved. The box score, season stats and player pages now show them under the new player."
            : "Move undone. The stats are back with the original player."}
        </p>
      )}
      {searchParams.error && MESSAGES[searchParams.error] && (
        <p role="alert" className="card" style={{ padding: "10px 14px", marginBottom: 14, color: "var(--red)", fontWeight: 600 }}>
          {MESSAGES[searchParams.error]}
        </p>
      )}

      <section style={{ marginBottom: 28 }}>
        <h2 className="section-title">Move stats to another player</h2>
        <p style={{ margin: "0 0 10px", fontSize: 13.5, color: "var(--muted)" }}>
          For when the wrong player was recorded. Everything from this game (points, fouls, minutes) moves to a teammate who has
          nothing recorded in it. Other games don&apos;t change, and you can undo it.
        </p>
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {teams.map((team) => {
            const ids = bundle.rosterByTeam[team.id] ?? [];
            const option = (id: string) => {
              const p = liveState.players[id];
              return (
                <option key={id} value={id}>
                  #{bundle.jerseyByPlayer[id]} {name(id)}
                  {appearsInGame(played, id) && p ? ` (${p.points} pts, ${p.reboundsTotal} reb, ${p.personalFouls} fouls)` : ""}
                </option>
              );
            };
            return (
              <form key={team.id} className="card" style={{ padding: "12px 14px", display: "flex", alignItems: "end", gap: 10, flexWrap: "wrap" }}>
                <input type="hidden" name="gameId" value={bundle.game.id} />
                <input type="hidden" name="teamId" value={team.id} />
                <strong style={{ flexBasis: "100%" }}>{team.label}</strong>
                {(
                  [
                    { field: "fromPlayerId", label: "Stats are now with", list: ids.filter((id) => appearsInGame(played, id)) },
                    { field: "toPlayerId", label: "They belong to", list: ids.filter((id) => !appearsInGame(played, id)) },
                  ] as const
                ).map(({ field, label, list }) => (
                  <label key={field} style={{ display: "flex", flexDirection: "column", gap: 4, flex: "1 1 220px", fontSize: 12.5 }}>
                    {label}
                    <select name={field} defaultValue="" style={{ padding: "8px", borderRadius: 6, border: "1px solid var(--border-strong)" }}>
                      <option value="">Choose a player</option>
                      {list.map(option)}
                    </select>
                  </label>
                ))}
                <ConfirmButton
                  formAction={movePlayerStatsAction}
                  message={`Move this game's stats to the other ${team.label} player you chose?`}
                  style={{ padding: "9px 14px", borderRadius: 6, border: "1px solid var(--border-strong)", fontWeight: 600, cursor: "pointer" }}
                >
                  Move stats
                </ConfirmButton>
              </form>
            );
          })}
          {moves.map((m) => {
            const { from_player_id, to_player_id } = m.payload as unknown as { from_player_id: string; to_player_id: string };
            return (
              <form key={m.client_uuid} action={undoMoveAction} className="card" style={{ padding: "10px 14px", display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                <input type="hidden" name="gameId" value={bundle.game.id} />
                <input type="hidden" name="moveUuid" value={m.client_uuid} />
                <span style={{ flex: 1 }}>
                  Moved: <strong>{name(from_player_id)}</strong> → <strong>{name(to_player_id)}</strong>
                </span>
                <button type="submit" className="button-secondary" style={{ fontSize: 12, padding: "6px 10px" }}>
                  Undo
                </button>
              </form>
            );
          })}
        </div>
      </section>

      <h2 className="section-title">Add missed shots</h2>
      <p className="card" style={{ padding: "12px 16px", margin: "0 0 18px", fontSize: 13.5, background: "var(--amber-bg)", borderColor: "var(--amber)" }}>
        Use this to add plays the stat-keeper <strong>missed</strong>, such as missed shots. For each player, type how many
        <strong> extra</strong> misses to add — not the total. Their made shots, points and the final score don&apos;t change; field
        goal %, free throw % and efficiency do. Each correction is recorded as a new play, so you can undo it below.
      </p>

      <form action={addMissesAction}>
        <input type="hidden" name="gameId" value={bundle.game.id} />

        {teams.map((team) => (
          <section key={team.id} style={{ marginBottom: 22 }}>
            <h2 className="section-title">
              {team.label} <span style={{ color: "var(--muted)", fontWeight: 500 }}>({team.score})</span>
            </h2>
            <div className="card" style={{ overflowX: "auto", padding: "4px 4px" }}>
              <table>
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Player</th>
                    <th>FG</th>
                    <th>3PT</th>
                    <th>FT</th>
                    <th>EFF</th>
                    <th>Add 2PT misses</th>
                    <th>Add 3PT misses</th>
                    <th>Add FT misses</th>
                  </tr>
                </thead>
                <tbody>
                  {(bundle.rosterByTeam[team.id] ?? []).map((id) => {
                    const p = liveState.players[id];
                    if (!p) return null;
                    return (
                      <tr key={id}>
                        <td>{bundle.jerseyByPlayer[id]}</td>
                        <td style={{ fontWeight: 700, whiteSpace: "nowrap" }}>{name(id)}</td>
                        <td style={{ whiteSpace: "nowrap" }}>
                          {p.fieldGoalMade}/{p.fieldGoalAttempted} <span style={{ color: "var(--muted)" }}>({pct(p.fieldGoalMade, p.fieldGoalAttempted)})</span>
                        </td>
                        <td>
                          {p.threePointMade}/{p.threePointAttempted}
                        </td>
                        <td>
                          {p.ftMade}/{p.ftAttempted}
                        </td>
                        <td style={{ fontWeight: 700 }}>{p.efficiency}</td>
                        <td>
                          <input type="number" name={`m2_${id}`} min={0} max={MAX_MISSES_PER_KIND} inputMode="numeric" style={numberInput} aria-label={`2PT misses to add for ${name(id)}`} />
                        </td>
                        <td>
                          <input type="number" name={`m3_${id}`} min={0} max={MAX_MISSES_PER_KIND} inputMode="numeric" style={numberInput} aria-label={`3PT misses to add for ${name(id)}`} />
                        </td>
                        <td>
                          <input type="number" name={`mf_${id}`} min={0} max={MAX_MISSES_PER_KIND} inputMode="numeric" style={numberInput} aria-label={`Free throw misses to add for ${name(id)}`} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        ))}

        <button type="submit" className="button-primary">
          Add these missed shots
        </button>
        <p style={{ fontSize: 12.5, color: "var(--muted)", margin: "8px 0 0" }}>
          Empty boxes add nothing. After saving, the table above shows the new totals.
        </p>
      </form>

      <section style={{ marginTop: 30 }}>
        <h2 className="section-title">Corrections already added</h2>
        {corrections.length === 0 ? (
          <p className="card" style={{ padding: 16, color: "var(--muted)" }}>None yet.</p>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {corrections.map((c) => (
              <form key={`${c.playerId}:${c.kind}`} action={undoCorrectionsAction} className="card" style={{ padding: "10px 14px", display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                <input type="hidden" name="gameId" value={bundle.game.id} />
                <input type="hidden" name="playerId" value={c.playerId} />
                <input type="hidden" name="kind" value={c.kind} />
                <span style={{ flex: 1 }}>
                  <strong>{name(c.playerId)}</strong> — {c.count} {KIND_LABEL[c.kind]}
                </span>
                <button type="submit" className="button-secondary" style={{ fontSize: 12, padding: "6px 10px" }}>
                  Undo
                </button>
              </form>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
