import { useState } from "react";
import ContestantChip from "../ContestantChip/ContestantChip";
import { Teams, type Contestant, type Season, type Show, type Team } from "../../../utils/Constants";
import { formatTeam } from "../../../utils/predictions";
import { getPredictionName, getTeamAsOf } from "../../../utils/util";
import "./TeamPredictor.css";

interface TeamPredictorProps {
  // Everyone still in going into the finale.
  contestants: Contestant[];
  season: Season;
  show?: Show;
  // The finale's episode number, for each contestant's team as of then
  // (a recruited Faithful is a Traitor by the finale).
  episodeNumber: number;
  // Saved team, else null.
  initialTeam: Team | null;
  hasSaved: boolean;
  isSaving: boolean;
  error?: string | null;
  onSubmit: (team: Team) => void;
}

const TEAMS: Team[] = [Teams.FAITHFUL, Teams.TRAITOR];

// The Traitors' finale prediction: whichever team is left standing wins and
// splits the pot, so users pick a team rather than a placement order.
const TeamPredictor = ({ contestants, season, show, episodeNumber, initialTeam, hasSaved, isSaving, error, onSubmit }: TeamPredictorProps) => {
  const [team, setTeam] = useState<Team | null>(initialTeam);
  // A saved prediction shows as a summary until "Update Prediction" is
  // clicked; the page remounts this after a save, returning to the summary.
  const [editing, setEditing] = useState(!hasSaved);

  const sorted = [...contestants].sort((a, b) =>
    getPredictionName(a, show).localeCompare(getPredictionName(b, show), undefined, { sensitivity: "base" })
  );
  const membersOf = (t: Team) => sorted.filter((c) => getTeamAsOf(c, episodeNumber, season) === t);
  const unknownCount = sorted.filter((c) => getTeamAsOf(c, episodeNumber, season) === null).length;

  const members = (t: Team) => {
    const list = membersOf(t);
    return list.length > 0 ? (
      <ul className="team-members" aria-label={`${formatTeam(t)} still in`}>
        {list.map((c) => (
          <li key={c.id} className="prediction-chip team-member">
            <ContestantChip contestant={c} season={season} show={show} />
          </li>
        ))}
      </ul>
    ) : (
      <p className="team-members-empty">None left</p>
    );
  };

  const errorMsg = error && <p className="prediction-error" role="alert">{error}</p>;

  if (!editing && initialTeam) {
    return (
      <div className="prediction-picker">
        <div className="prediction-summary">
          <p className="prediction-summary-text">
            You have predicted the <strong>{formatTeam(initialTeam)}</strong> will win the season.
          </p>
        </div>
        <div className={`team-summary team-${initialTeam.toLowerCase()}`}>{members(initialTeam)}</div>
        <div className="prediction-actions">
          <button type="button" className="prediction-submit" onClick={() => setEditing(true)}>Update Prediction</button>
        </div>
        {errorMsg}
      </div>
    );
  }

  return (
    <div className="prediction-picker">
      <p className="prediction-instructions">It's the finale! Will the Faithfuls or the Traitors win?</p>
      <div className="team-options" role="group" aria-label="Winning team">
        {TEAMS.map((t) => {
          const selected = team === t;
          const count = membersOf(t).length;
          return (
            <button
              key={t}
              type="button"
              aria-pressed={selected}
              className={`team-option team-${t.toLowerCase()}${selected ? " team-option-selected" : ""}`}
              onClick={() => setTeam(t)}
            >
              <span className="team-option-header">
                <span className="team-option-name">{formatTeam(t)}</span>
                <span className="team-option-count">{count} still in</span>
              </span>
              {members(t)}
            </button>
          );
        })}
      </div>
      {unknownCount > 0 && (
        <p className="team-unknown-note">
          {unknownCount} {unknownCount === 1 ? "contestant's team hasn't" : "contestants' teams haven't"} been set yet.
        </p>
      )}
      <div className="prediction-actions">
        <button
          type="button"
          className="prediction-submit"
          disabled={!team || isSaving || (hasSaved && team === initialTeam)}
          onClick={() => team && onSubmit(team)}
        >
          {isSaving ? "Saving..." : hasSaved ? "Save Prediction" : "Submit Prediction"}
        </button>
        {hasSaved && (
          <button
            type="button"
            className="prediction-cancel"
            disabled={isSaving}
            onClick={() => { setTeam(initialTeam); setEditing(false); }}
          >
            Cancel
          </button>
        )}
      </div>
      {errorMsg}
    </div>
  );
};

export default TeamPredictor;
