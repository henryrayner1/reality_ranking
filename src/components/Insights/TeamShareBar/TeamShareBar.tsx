import type { Team } from "../../../utils/Constants";
import { formatPercent, formatTeam } from "../../../utils/predictions";
import "./TeamShareBar.css";

const TEAMS: Team[] = ["FAITHFUL", "TRAITOR"];

// The Traitors: one bar split between the Faithfuls' and the Traitors' share
// (of finale predictions, or of an episode's Winner rankings), in the two
// team colours (on :root in index.css).
const TeamShareBar = ({ shares, compact = false }: { shares: Record<Team, number>; compact?: boolean }) => {
  const summary = TEAMS.map((t) => `${formatTeam(t)} ${formatPercent(shares[t])}`).join(", ");
  return (
    <div className={`team-share${compact ? " team-share-compact" : ""}`}>
      <div className="team-share-labels">
        {TEAMS.map((t) => (
          <span key={t} className={`team-share-label team-share-${t.toLowerCase()}`}>
            {formatTeam(t)} {formatPercent(shares[t])}
          </span>
        ))}
      </div>
      <div className="team-share-track" role="img" aria-label={summary} title={summary}>
        {TEAMS.map((t) =>
          shares[t] > 0 ? (
            <div key={t} className={`team-share-segment team-share-${t.toLowerCase()}`} style={{ width: `${Math.min(100, shares[t] * 100)}%` }} />
          ) : null
        )}
      </div>
    </div>
  );
};

export default TeamShareBar;
