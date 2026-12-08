import Link from "next/link";
import { notFound } from "next/navigation";
import { fetchGameBundle } from "../../../../../../lib/gameData";
import {
  computeLiveGameState,
  displayPlayerName,
  filterVoidedEvents,
  isCorrectionEvent,
  MAX_MISSES_PER_KIND,
  MAX_PLAYERS_PER_GAME,
  type GameEvent,
} from "@courtstats/shared";
import { addMissesAction, undoCorrectionsAction } from "./actions";

export const dynamic = "force-dynamic";

const MESSAGES: Record<string, string> = {
  none: "Nothing to add — enter at least one number.",
  empty: "This game has no recorded plays to correct.",
  toomany: "That's too many at once. Add them in smaller batches.",
  failed: "The corrections couldn't be saved. Nothing was changed — please try again.",
  nothing: "There was nothing left to undo.",
  limit: `Nothing was added: only ${MAX_PLAYERS_PER_GAME} players per team can play in a game, and that team is already full. Check that you picked the right player.`,
};

function pct(made: number, attempted: number): string {
  return attempted > 0 ? `${Math.round((made / attempted) * 100)}%` : "-";
}

const numberInput = { width: 64, padding: "6px 8px", borderRadius: 6, border: "1px solid var(--border-strong)", textAlign: "center" } as const;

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
  searchParams: { added?: string; undone?: string; error?: string };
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
      {searchParams.error && MESSAGES[searchParams.error] && (
        <p role="alert" className="card" style={{ padding: "10px 14px", marginBottom: 14, color: "var(--red)", fontWeight: 600 }}>
          {MESSAGES[searchParams.error]}
        </p>
      )}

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
