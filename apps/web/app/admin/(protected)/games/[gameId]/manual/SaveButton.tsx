"use client";

import { useState } from "react";
import { MAX_PLAYERS_PER_GAME } from "@courtstats/shared";

/**
 * Stops the form before it is sent when a team has numbers for more players than
 * a game allows, so nothing typed is lost. The server action checks again.
 */
export function SaveButton() {
  const [problem, setProblem] = useState("");

  return (
    <>
      {problem && (
        <p role="alert" className="card" style={{ padding: "10px 14px", marginBottom: 14, color: "var(--red)", fontWeight: 600 }}>
          {problem}
        </p>
      )}
      <button
        type="submit"
        className="button-primary"
        onClick={(event) => {
          const teams = Array.from(event.currentTarget.form?.querySelectorAll<HTMLElement>("[data-team]") ?? []);
          const over = teams.flatMap((team) => {
            const played = Array.from(team.querySelectorAll("tbody tr")).filter((row) =>
              Array.from(row.querySelectorAll("input")).some((input) => Number(input.value) > 0),
            ).length;
            return played > MAX_PLAYERS_PER_GAME ? [`${team.dataset.team} has numbers for ${played} players`] : [];
          });
          if (over.length > 0) event.preventDefault();
          setProblem(
            over.length > 0 ? `Not saved: ${over.join(" and ")}. Only ${MAX_PLAYERS_PER_GAME} players per team can play in a game.` : "",
          );
        }}
      >
        Save stats and mark the game Final
      </button>
    </>
  );
}
