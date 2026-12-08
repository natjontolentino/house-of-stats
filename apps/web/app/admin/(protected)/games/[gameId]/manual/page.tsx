import Link from "next/link";
import { notFound } from "next/navigation";
import { fetchGameBundle } from "../../../../../../lib/gameData";
import { displayPlayerName, filterVoidedEvents, hasTrackedStats, isManualEvent, MAX_MANUAL_PER_STAT, MAX_PLAYERS_PER_GAME, type GameEvent } from "@courtstats/shared";
import { saveManualBoxScoreAction } from "./actions";
import { SaveButton } from "./SaveButton";

export const dynamic = "force-dynamic";

const COLUMNS = [
  { key: "m2", label: "2PT made" },
  { key: "a2", label: "2PT att." },
  { key: "m3", label: "3PT made" },
  { key: "a3", label: "3PT att." },
  { key: "mf", label: "FT made" },
  { key: "af", label: "FT att." },
  { key: "oreb", label: "Off. reb" },
  { key: "dreb", label: "Def. reb" },
  { key: "ast", label: "AST" },
  { key: "stl", label: "STL" },
  { key: "blk", label: "BLK" },
  { key: "tov", label: "TO" },
  { key: "pf", label: "Fouls" },
] as const;

const numberInput = { width: 52, padding: "6px 4px", borderRadius: 6, border: "1px solid var(--border-strong)", textAlign: "center" } as const;

/** What was saved before, per player, so the form opens filled in and can be fixed and saved again. */
function previousEntry(events: GameEvent[]) {
  const out: Record<string, Record<string, number>> = {};
  const qs: Record<string, Record<number, number>> = {};
  for (const e of filterVoidedEvents(events)) {
    if (!isManualEvent(e) || !e.player_id) continue;
    const s = (out[e.player_id] ??= {});
    const inc = (k: string) => (s[k] = (s[k] ?? 0) + 1);
    const pts = (e.payload as { points?: number }).points;
    const kind = (e.payload as { kind?: string }).kind;
    switch (e.event_type) {
      case "shot_made":
        inc(pts === 3 ? "m3" : "m2");
        inc(pts === 3 ? "a3" : "a2");
        break;
      case "shot_missed":
        inc(pts === 3 ? "a3" : "a2");
        break;
      case "free_throw_made":
        inc("mf");
        inc("af");
        break;
      case "free_throw_missed":
        inc("af");
        break;
      case "rebound":
        inc(kind === "offensive" ? "oreb" : "dreb");
        break;
      case "assist":
        inc("ast");
        break;
      case "steal":
        inc("stl");
        break;
      case "block":
        inc("blk");
        break;
      case "turnover":
        inc("tov");
        break;
      case "foul_personal":
        inc("pf");
        break;
    }
    if (e.team_id && (e.event_type === "shot_made" || e.event_type === "free_throw_made")) {
      const q = (qs[e.team_id] ??= {});
      q[e.period] = (q[e.period] ?? 0) + (e.event_type === "free_throw_made" ? 1 : pts ?? 0);
    }
  }
  return { players: out, quarters: qs };
}

const MESSAGES: Record<string, string> = {
  tracked: "This game was tracked with the mobile app, so its stats can't be typed in here. Use \"Correct stats\" instead.",
  none: "Nothing to save — type at least one number.",
  limit: `Not saved: only ${MAX_PLAYERS_PER_GAME} players per team can play in a game.`,
  toomany: "That's too many numbers for one game — check for a typo (e.g. 200 instead of 20).",
  failed: "The stats couldn't be saved. Please try again.",
  missing: "This game couldn't be found.",
  live: "A tracker phone is tracking this game right now. Close the game on the phone (or wait a few minutes), then try again.",
};

export default async function ManualBoxScorePage({
  params,
  searchParams,
}: {
  params: { gameId: string };
  searchParams: { saved?: string; error?: string; warn?: string; team?: string };
}) {
  const bundle = await fetchGameBundle(params.gameId);
  if (!bundle) notFound();

  const live = filterVoidedEvents(bundle.events);
  const tracked = hasTrackedStats(live);
  const prev = previousEntry(bundle.events);
  const hadEntry = Object.keys(prev.players).length > 0;
  const name = (id: string) => (bundle.players[id] ? displayPlayerName(bundle.players[id], bundle.settings) : "?");

  const teams = [
    { id: bundle.game.away_team_id, label: bundle.awayTeam.name },
    { id: bundle.game.home_team_id, label: bundle.homeTeam.name },
  ];
  const hasQuarters = Object.values(prev.quarters).some((q) => Object.keys(q).some((p) => Number(p) > 1));

  return (
    <main className="page" style={{ maxWidth: 1100 }}>
      <p style={{ margin: "4px 0 8px", fontSize: 13 }}>
        <Link href={`/admin/games/${bundle.game.id}`}>← Edit game</Link>
      </p>
      <h1 style={{ fontSize: 22, margin: "0 0 6px" }}>Enter stats by hand</h1>
      <p style={{ margin: "0 0 16px", color: "var(--muted)", fontSize: 14 }}>
        {bundle.awayTeam.name} vs {bundle.homeTeam.name}
      </p>

      {searchParams.saved && (
        <p role="status" className="card" style={{ padding: "10px 14px", marginBottom: 14, color: "var(--green)", fontWeight: 600 }}>
          Saved. The game is now Final, and its box score, standings, season stats and player pages use these numbers.{" "}
          <Link href={`/games/${bundle.game.id}`}>View the game page →</Link>
        </p>
      )}
      {searchParams.warn === "quarters" && (
        <p role="alert" className="card" style={{ padding: "10px 14px", marginBottom: 14, color: "var(--red)", fontWeight: 600 }}>
          The score by quarter was NOT saved: the quarters for{" "}
          {searchParams.team === bundle.game.home_team_id ? bundle.homeTeam.name : bundle.awayTeam.name} don&apos;t add up to
          that team&apos;s points from the players (or can&apos;t be split that way). Fix the quarters below and save again.
        </p>
      )}
      {searchParams.error && MESSAGES[searchParams.error] && (
        <p role="alert" className="card" style={{ padding: "10px 14px", marginBottom: 14, color: "var(--red)", fontWeight: 600 }}>
          {MESSAGES[searchParams.error]}
        </p>
      )}

      {tracked ? (
        <p className="card" style={{ padding: 16 }}>
          {MESSAGES.tracked} <Link href={`/admin/games/${bundle.game.id}/stats`}>Correct stats →</Link>
        </p>
      ) : (
        <>
          <p className="card" style={{ padding: "12px 16px", margin: "0 0 18px", fontSize: 13.5, background: "var(--amber-bg)", borderColor: "var(--amber)" }}>
            For a game that wasn&apos;t tracked with the app: copy each player&apos;s <strong>totals</strong> from the paper scoresheet.
            Leave a box empty for 0. If your sheet only counts baskets, leave the <strong>att.</strong> boxes empty — they then
            count the same as made. Points and the final score are worked out from the baskets. Saving marks the game
            <strong> Final</strong>; you can come back, fix a number and save again (it replaces what was saved before).
            {hadEntry ? " The boxes below show what was saved last time." : ""}
          </p>

          <form action={saveManualBoxScoreAction}>
            <input type="hidden" name="gameId" value={bundle.game.id} />

            {teams.map((team) => (
              <section key={team.id} data-team={team.label} style={{ marginBottom: 22 }}>
                <h2 className="section-title">{team.label}</h2>
                <div className="card" style={{ overflowX: "auto", padding: "4px 4px" }}>
                  <table>
                    <thead>
                      <tr>
                        <th>#</th>
                        <th>Player</th>
                        {COLUMNS.map((c) => (
                          <th key={c.key} style={{ fontSize: 11.5, whiteSpace: "nowrap" }}>
                            {c.label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {(bundle.rosterByTeam[team.id] ?? []).map((id) => {
                        const before = prev.players[id] ?? {};
                        return (
                          <tr key={id}>
                            <td>{bundle.jerseyByPlayer[id]}</td>
                            <td style={{ fontWeight: 700, whiteSpace: "nowrap" }}>{name(id)}</td>
                            {COLUMNS.map((c) => (
                              <td key={c.key}>
                                <input
                                  type="number"
                                  name={`${c.key}_${id}`}
                                  min={0}
                                  max={MAX_MANUAL_PER_STAT}
                                  inputMode="numeric"
                                  defaultValue={before[c.key] ? String(before[c.key]) : ""}
                                  style={numberInput}
                                  aria-label={`${c.label} for ${name(id)}`}
                                />
                              </td>
                            ))}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </section>
            ))}

            <section className="card" style={{ padding: "12px 16px", marginBottom: 18 }}>
              <label style={{ display: "flex", gap: 8, alignItems: "center", fontWeight: 600 }}>
                <input type="checkbox" name="useQuarters" defaultChecked={hasQuarters} />
                Also save the score by quarter (optional)
              </label>
              <p style={{ fontSize: 12.5, color: "var(--muted)", margin: "6px 0 10px" }}>
                Each team&apos;s quarters must add up to its players&apos; points. Leave overtime empty if there was none.
              </p>
              <div style={{ overflowX: "auto" }}>
                <table>
                  <thead>
                    <tr>
                      <th>Team</th>
                      {["Q1", "Q2", "Q3", "Q4", "OT1", "OT2", "OT3", "OT4"].map((q) => (
                        <th key={q}>{q}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {teams.map((team) => (
                      <tr key={team.id}>
                        <td style={{ fontWeight: 700, whiteSpace: "nowrap" }}>{team.label}</td>
                        {[1, 2, 3, 4, 5, 6, 7, 8].map((q) => {
                          const v = hasQuarters ? prev.quarters[team.id]?.[q] : undefined;
                          return (
                            <td key={q}>
                              <input
                                type="number"
                                name={`q${q}_${team.id}`}
                                min={0}
                                inputMode="numeric"
                                defaultValue={v !== undefined ? String(v) : hasQuarters && q <= 4 ? "0" : ""}
                                style={numberInput}
                                aria-label={`${team.label} points in ${q <= 4 ? `quarter ${q}` : `overtime ${q - 4}`}`}
                              />
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <SaveButton />
          </form>
        </>
      )}
    </main>
  );
}
