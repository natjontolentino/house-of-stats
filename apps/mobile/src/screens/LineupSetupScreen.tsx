import { useState } from "react";
import { View, Text, Pressable, StyleSheet, ScrollView } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { MAX_PLAYERS_PER_GAME } from "@courtstats/shared";
import type { CachedGameBundle } from "../db/localDb";

export interface StartingLineups {
  home: string[];
  away: string[];
  /** Who is playing, set only for a team with more players than a game allows. */
  homeSquad?: string[];
  awaySquad?: string[];
}

/**
 * Pre-game step 3 (spec 6.13): the tracker sets the starting five for each team.
 * A team with more than MAX_PLAYERS_PER_GAME players first has to be cut down to
 * who is playing in this game.
 */
export function LineupSetupScreen({
  bundle,
  onStart,
}: {
  bundle: CachedGameBundle;
  onStart: (lineups: StartingLineups) => void;
}) {
  const insets = useSafeAreaInsets();
  const game = bundle.game as { home_team_id: string; away_team_id: string };
  const homeTeam = bundle.homeTeam as { name: string };
  const awayTeam = bundle.awayTeam as { name: string };
  const homeRoster = bundle.rosterByTeam[game.home_team_id] ?? [];
  const awayRoster = bundle.rosterByTeam[game.away_team_id] ?? [];
  const homeTooBig = homeRoster.length > MAX_PLAYERS_PER_GAME;
  const awayTooBig = awayRoster.length > MAX_PLAYERS_PER_GAME;

  const [step, setStep] = useState<"squad" | "starters">(homeTooBig || awayTooBig ? "squad" : "starters");
  // Everyone starts selected, so the scorer only has to tap off who isn't playing.
  const [homeSquad, setHomeSquad] = useState<string[]>(homeRoster);
  const [awaySquad, setAwaySquad] = useState<string[]>(awayRoster);
  const [homeFive, setHomeFive] = useState<string[]>([]);
  const [awayFive, setAwayFive] = useState<string[]>([]);

  const toggle = (list: string[], setList: (v: string[]) => void, playerId: string, max: number) => {
    if (list.includes(playerId)) {
      setList(list.filter((id) => id !== playerId));
    } else if (list.length < max) {
      setList([...list, playerId]);
    }
  };

  const squadReady = [homeSquad, awaySquad].every((squad, i) => {
    const tooBig = i === 0 ? homeTooBig : awayTooBig;
    return !tooBig || (squad.length >= 5 && squad.length <= MAX_PLAYERS_PER_GAME);
  });
  const ready = step === "squad" ? squadReady : homeFive.length === 5 && awayFive.length === 5;

  const next = () => {
    if (step === "squad") {
      // A starter who has since been taken out of the squad is no longer a starter.
      setHomeFive((five) => five.filter((id) => homeSquad.includes(id)));
      setAwayFive((five) => five.filter((id) => awaySquad.includes(id)));
      setStep("starters");
      return;
    }
    onStart({
      home: homeFive,
      away: awayFive,
      homeSquad: homeTooBig ? homeSquad : undefined,
      awaySquad: awayTooBig ? awaySquad : undefined,
    });
  };

  const squadLabel = (squad: string[]) =>
    squad.length > MAX_PLAYERS_PER_GAME
      ? `${squad.length} selected, remove ${squad.length - MAX_PLAYERS_PER_GAME}`
      : `${squad.length}/${MAX_PLAYERS_PER_GAME}`;

  return (
    <View
      style={[
        styles.container,
        // Fix Round 2, B1: paddingTop was missing here too — see GameListScreen.
        {
          paddingTop: 24 + insets.top,
          paddingBottom: 24 + insets.bottom,
          paddingLeft: 24 + insets.left,
          paddingRight: 24 + insets.right,
        },
      ]}
    >
      <Text style={styles.title}>{step === "squad" ? "Who is playing this game?" : "Set starting lineups"}</Text>
      {step === "squad" && (
        <Text style={styles.hint}>
          Only {MAX_PLAYERS_PER_GAME} players per team can play. Tap the ones who are not playing.
        </Text>
      )}
      {/* style={{flex:1}} bounds this row's height to the space between the
          title and the Start button; without it a ScrollView sizes itself to
          its content instead of the available space, so nothing below ever
          becomes scrollable — on a short landscape phone screen that left
          most of the roster completely unreachable. contentContainerStyle's
          flexGrow:1 then lets that bounded height reach each TeamPicker's own
          vertical ScrollView. */}
      <ScrollView key={step} horizontal style={{ flex: 1 }} contentContainerStyle={{ flexGrow: 1, gap: 24 }}>
        {step === "squad" ? (
          <>
            {homeTooBig && (
              <TeamPicker
                name={homeTeam.name}
                count={squadLabel(homeSquad)}
                playerIds={homeRoster}
                players={bundle.players}
                jerseys={bundle.jerseyByPlayer}
                selected={homeSquad}
                onToggle={(id) => toggle(homeSquad, setHomeSquad, id, MAX_PLAYERS_PER_GAME)}
              />
            )}
            {awayTooBig && (
              <TeamPicker
                name={awayTeam.name}
                count={squadLabel(awaySquad)}
                playerIds={awayRoster}
                players={bundle.players}
                jerseys={bundle.jerseyByPlayer}
                selected={awaySquad}
                onToggle={(id) => toggle(awaySquad, setAwaySquad, id, MAX_PLAYERS_PER_GAME)}
              />
            )}
          </>
        ) : (
          <>
            <TeamPicker
              name={homeTeam.name}
              count={`${homeFive.length}/5`}
              playerIds={homeRoster.filter((id) => homeSquad.includes(id))}
              players={bundle.players}
              jerseys={bundle.jerseyByPlayer}
              selected={homeFive}
              onToggle={(id) => toggle(homeFive, setHomeFive, id, 5)}
            />
            <TeamPicker
              name={awayTeam.name}
              count={`${awayFive.length}/5`}
              playerIds={awayRoster.filter((id) => awaySquad.includes(id))}
              players={bundle.players}
              jerseys={bundle.jerseyByPlayer}
              selected={awayFive}
              onToggle={(id) => toggle(awayFive, setAwayFive, id, 5)}
            />
          </>
        )}
      </ScrollView>
      <View style={styles.buttons}>
        {step === "starters" && (homeTooBig || awayTooBig) && (
          <Pressable style={styles.backButton} onPress={() => setStep("squad")}>
            <Text style={styles.backButtonText}>Change players</Text>
          </Pressable>
        )}
        <Pressable style={[styles.startButton, !ready && styles.startButtonDisabled]} disabled={!ready} onPress={next}>
          <Text style={styles.startButtonText}>{step === "squad" ? "Next: starting five" : "Start game"}</Text>
        </Pressable>
      </View>
    </View>
  );
}

function TeamPicker({
  name,
  count,
  playerIds,
  players,
  jerseys,
  selected,
  onToggle,
}: {
  name: string;
  count: string;
  playerIds: string[];
  players: Record<string, unknown>;
  jerseys: Record<string, string>;
  selected: string[];
  onToggle: (id: string) => void;
}) {
  return (
    <View style={{ minWidth: 260, flex: 1 }}>
      <Text style={styles.teamName}>
        {name} ({count})
      </Text>
      <ScrollView style={{ flex: 1 }} showsVerticalScrollIndicator>
        {playerIds.map((id) => {
          const player = players[id] as { nickname: string } | undefined;
          const isSelected = selected.includes(id);
          return (
            <Pressable
              key={id}
              style={[styles.playerRow, isSelected && styles.playerRowSelected]}
              onPress={() => onToggle(id)}
            >
              <Text style={styles.jersey}>{jerseys[id]}</Text>
              <Text style={styles.playerName}>{player?.nickname}</Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 24, backgroundColor: "#f5f5f7" },
  title: { fontSize: 22, fontWeight: "700", marginBottom: 16 },
  hint: { fontSize: 14, color: "#555", marginTop: -8, marginBottom: 12 },
  teamName: { fontSize: 16, fontWeight: "600", marginBottom: 8 },
  playerRow: {
    flexDirection: "row",
    gap: 10,
    padding: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#e2e2e6",
    marginBottom: 6,
    backgroundColor: "white",
  },
  playerRowSelected: { backgroundColor: "#fde9c8", borderColor: "#f5a623" },
  jersey: { width: 24, color: "#666" },
  playerName: { fontWeight: "500" },
  buttons: { flexDirection: "row", gap: 12, marginTop: 16 },
  backButton: { borderRadius: 10, padding: 16, alignItems: "center", borderWidth: 1, borderColor: "#999" },
  backButtonText: { fontWeight: "700", fontSize: 15, color: "#333" },
  startButton: { flex: 1, backgroundColor: "#1a8f4c", borderRadius: 10, padding: 16, alignItems: "center" },
  startButtonDisabled: { backgroundColor: "#aaa" },
  startButtonText: { color: "white", fontWeight: "700", fontSize: 15 },
});
