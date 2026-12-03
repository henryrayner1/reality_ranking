import { useState } from "react";
import "./TraitorsWinnerHelp.css";

const STORAGE_KEY = "traitorsWinnerHelpCollapsed";

const readCollapsed = () => {
  try {
    return localStorage.getItem(STORAGE_KEY) === "1";
  } catch {
    return false;
  }
};

// Circled + / × drawn as SVG: a text glyph in a bordered circle sits off
// center (fonts place "+" above the middle of the line box).
const CircledIcon = ({ mark }: { mark: "plus" | "cross" }) => (
  <svg className="traitors-winner-help-icon" viewBox="0 0 16 16" aria-hidden="true">
    <circle cx="8" cy="8" r="7" fill="none" stroke="currentColor" strokeWidth="1.3" />
    <path
      d={mark === "plus" ? "M8 4.5v7M4.5 8h7" : "M5.5 5.5l5 5M10.5 5.5l-5 5"}
      stroke="currentColor"
      strokeWidth="1.3"
      strokeLinecap="round"
    />
  </svg>
);

// How the Traitors' Winner tab works (team cards + the season-winner pick).
// Open until the user collapses it; that choice is remembered.
const TraitorsWinnerHelp = () => {
  const [open, setOpen] = useState(() => !readCollapsed());
  return (
    <details
      className="traitors-winner-help"
      open={open}
      onToggle={(event) => {
        const isOpen = (event.currentTarget as HTMLDetailsElement).open;
        setOpen(isOpen);
        try {
          localStorage.setItem(STORAGE_KEY, isOpen ? "0" : "1");
        } catch {
          // Storage unavailable (e.g. private mode): just don't remember it.
        }
      }}
    >
      <summary>How Winner rankings work on The Traitors</summary>
      <ol>
        <li>
          <strong>Rank each team in its own card.</strong> Click <CircledIcon mark="plus" /> in
          the Traitors or Faithfuls card to start that team's ranking for the episode, then drag the player you think is
          most likely to win to the top. You can rank just one team; the other keeps the order from your last ranking.
        </li>
        <li>
          <strong>Pick who will win the season.</strong> In the box under the episode's <CircledIcon mark="cross" /> Episode
          button (beside the cards, or below them on a phone), choose Faithfuls or Traitors. Everyone on your winning team counts ahead of everyone on the other team.
        </li>
        <li>
          <strong>Submit Rankings.</strong> The episode number of the team you picked is highlighted in its card.
        </li>
      </ol>
      <p className="traitors-winner-help-note">
        Recruited Faithfuls move to the Traitors card from the episode they're recruited in.
      </p>
    </details>
  );
};

export default TraitorsWinnerHelp;
