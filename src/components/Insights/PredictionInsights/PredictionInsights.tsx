import { useState } from "react";
import ContestantChip from "../../Predictions/ContestantChip/ContestantChip";
import PredictionVoteBars from "../PredictionVoteBars/PredictionVoteBars";
import FinalePlacementBars from "../FinalePlacementBars/FinalePlacementBars";
import PageLoading from "../../PageLoading/PageLoading";
import * as AdminUI from "../../../utils/AdminComponents";
import { ShowFormats, type Contestant, type Episode, type PredictionInsightsEpisode, type Season, type Show, type Team } from "../../../utils/Constants";
import {
  formatPercent,
  formatTeam,
  getHistoryEpisodes,
  getOriginalTraitorIds,
  getEpisodeEliminations,
  getFinaleStandings,
  getPredictionStandings,
  getRemainingContestants,
  getTeamShares,
  getWinningTeam,
  type FinaleStanding,
  type PredictionStanding,
} from "../../../utils/predictions";
import { getPredictionName } from "../../../utils/util";
import { TeamTag } from "../../Predictions/PredictionHistory/PredictionHistory";
import "../../Predictions/PredictionHistory/PredictionHistory.css";
import "./PredictionInsights.css";

interface PredictionInsightsProps {
  currSeason: Season | null;
  currShow: Show | null;
  insights: PredictionInsightsEpisode[];
  loadingFlag: boolean;
}

const TOP_COUNT = 3;
const TEAMS: Team[] = ["FAITHFUL", "TRAITOR"];

// The Traitors' finale: one bar split between the two teams' shares.
const TeamShareBar = ({ shares }: { shares: Record<Team, number> }) => {
  const summary = TEAMS.map((t) => `${formatTeam(t)} ${formatPercent(shares[t])}`).join(", ");
  return (
    <div className="finale-bars-wrap">
      <div className="team-share-labels">
        {TEAMS.map((t) => (
          <span key={t} className={`team-share-label team-share-${t.toLowerCase()}`}>
            {formatTeam(t)} {formatPercent(shares[t])}
          </span>
        ))}
      </div>
      <div className="finale-bar-track team-share-track" role="img" aria-label={summary} title={summary}>
        {TEAMS.map((t) =>
          shares[t] > 0 ? (
            <div key={t} className={`finale-bar-segment team-share-${t.toLowerCase()}`} style={{ width: `${Math.min(100, shares[t] * 100)}%` }} />
          ) : null
        )}
      </div>
    </div>
  );
};

// Insights' Predictions view: the Predictions page's Past episodes layout,
// with everyone's aggregate picks in place of the user's own. Only aired
// episodes have data (the endpoint never returns still-open ones).
const PredictionInsights = ({ currSeason, currShow, insights, loadingFlag }: PredictionInsightsProps) => {
  const [viewAllEpisodeId, setViewAllEpisodeId] = useState<string | null>(null);

  if (loadingFlag) return <PageLoading />;
  if (!currSeason || currSeason.contestants.length === 0) {
    return <p className="insights-placeholder">No contestants have been added to this season yet.</p>;
  }
  if (insights.length === 0) {
    return <p className="insights-placeholder">No predictions yet. Episodes appear here once they air.</p>;
  }

  const show = currShow ?? undefined;
  const byId = new Map(currSeason.contestants.map((c) => [c.id, c]));
  const aggByEpisode = new Map(insights.map((agg) => [agg.episodeId, agg]));
  const nameOf = (id: string) => {
    const c = byId.get(id);
    return c ? getPredictionName(c, show) : "";
  };
  const toBars = (standings: PredictionStanding[]) =>
    standings.map((s) => ({ id: s.contestantId, name: nameOf(s.contestantId), percent: s.percent }));

  const toFinaleBars = (standings: FinaleStanding[]) =>
    standings.map((s, i) => ({
      id: s.contestantId,
      name: nameOf(s.contestantId),
      position: i + 1,
      averagePlacement: s.averagePlacement,
      shares: s.shares,
    }));

  const standingsFor = (ep: Episode, agg: PredictionInsightsEpisode) =>
    getPredictionStandings(agg, getRemainingContestants(currSeason, ep.episodeNumber));
  const finaleStandingsFor = (ep: Episode, agg: PredictionInsightsEpisode) =>
    getFinaleStandings(agg, getRemainingContestants(currSeason, ep.episodeNumber));

  // The finale's last column is the consensus predicted order (from every
  // placement in each prediction), not just winner picks.
  const renderBars = (ep: Episode, agg: PredictionInsightsEpisode, limit?: number) =>
    ep.isFinale ? (
      <FinalePlacementBars bars={toFinaleBars(finaleStandingsFor(ep, agg).slice(0, limit))} />
    ) : (
      <PredictionVoteBars bars={toBars(standingsFor(ep, agg).slice(0, limit))} />
    );

  const viewAllEpisode = viewAllEpisodeId ? (currSeason.episodes ?? []).find((e) => e.id === viewAllEpisodeId) : null;
  const viewAllAgg = viewAllEpisode ? aggByEpisode.get(viewAllEpisode.id) : undefined;

  return (
    <section className="insights-predictions-card prediction-history-card">
      <ul className="prediction-history">
        {getHistoryEpisodes(currSeason, currShow).map((ep) => {
          const agg = aggByEpisode.get(ep.id);
          const standings = agg ? standingsFor(ep, agg) : [];
          // Pre-season Traitor picks: everyone picks several, so show as many
          // of the most-picked as there are picks (ties included).
          const pickCount = ep.isPreSeason ? Math.max(1, ep.eliminationCount ?? 1) : 1;
          const top = standings.filter((s) => s.rank <= pickCount && s.votes > 0);
          const originalTraitors = ep.isPreSeason ? getOriginalTraitorIds(currSeason) : null;
          const actual = getEpisodeEliminations(ep);
          const actualSorted = [...actual].sort((a, b) => (a.placement ?? Infinity) - (b.placement ?? Infinity));
          const noElimination = actual.length === 0 && ep.eliminationCount === 0 && !ep.isFinale;
          const verb = ep.isFinale ? "win" : "go home";
          // The Traitors' finale was predicted as a team.
          const teamFinale = ep.isFinale && currShow?.format === ShowFormats.TRAITORS;
          const teamShares = teamFinale && agg && agg.predictorCount > 0 ? getTeamShares(agg) : null;
          const topShare = teamShares ? Math.max(teamShares.FAITHFUL, teamShares.TRAITOR) : 0;
          const topTeams = teamShares ? TEAMS.filter((t) => teamShares[t] === topShare && topShare > 0) : [];
          const winningTeam = teamFinale ? getWinningTeam(ep, currSeason) : null;

          return (
            <li key={ep.id} className="history-row insights-prediction-row">
              <div className="history-heading">
                {ep.isPreSeason ? "Pre-season" : `Episode ${ep.episodeNumber}`}
                {ep.isFinale && <span className="history-finale-badge">Finale</span>}
                {agg && <span className="insights-prediction-count">{agg.predictorCount} {agg.predictorCount === 1 ? "prediction" : "predictions"}</span>}
              </div>
              <div className="history-section">
                <span className="history-label">{ep.isPreSeason ? "Most predicted Traitors" : `Most predicted to ${verb}`}</span>
                <div className="history-people">
                  {teamFinale
                    ? topTeams.length > 0
                      ? topTeams.map((t) => <TeamTag key={t} team={t} note={formatPercent(teamShares![t])} />)
                      : <span className="history-empty">No predictions</span>
                    : top.length > 0
                    ? top.map((s) => {
                        const c = byId.get(s.contestantId) as Contestant;
                        return (
                          <div key={s.contestantId} className="prediction-chip history-person">
                            <ContestantChip contestant={c} season={currSeason} show={show} note={formatPercent(s.percent)} />
                          </div>
                        );
                      })
                    : <span className="history-empty">No predictions</span>}
                </div>
              </div>
              <div className="history-section">
                <span className="history-label">{ep.isPreSeason ? "Traitors" : ep.isFinale ? "Final results" : "Eliminated"}</span>
                <div className="history-people">
                  {ep.isPreSeason
                    ? originalTraitors
                      ? currSeason.contestants.filter((c) => originalTraitors.has(c.id)).map((c) => (
                          <div key={c.id} className="prediction-chip history-person">
                            <ContestantChip contestant={c} season={currSeason} show={show} />
                          </div>
                        ))
                      : <span className="history-empty">Not revealed yet</span>
                    : actual.length > 0
                    ? actualSorted.map((a) => {
                        const c = byId.get(a.contestantId);
                        return c ? (
                          <div key={a.contestantId} className="prediction-chip history-person">
                            <ContestantChip contestant={c} season={currSeason} show={show} placement={a.placement} />
                          </div>
                        ) : null;
                      })
                    : <span className="history-empty">{noElimination ? "No elimination" : "Results pending"}</span>}
                </div>
                {winningTeam && <span className="history-winner">Winners: the {formatTeam(winningTeam)}</span>}
              </div>
              <div className="history-section">
                <span className="history-label">{teamFinale ? "Predicted winning team" : ep.isFinale ? "Predicted final order" : "Top predicted"}</span>
                {teamFinale ? (
                  teamShares ? <TeamShareBar shares={teamShares} /> : <span className="history-empty">No predictions</span>
                ) : agg ? (
                  <>
                    {renderBars(ep, agg, TOP_COUNT)}
                    {standings.length > TOP_COUNT && (
                      <button type="button" className="insights-view-all" onClick={() => setViewAllEpisodeId(ep.id)}>
                        View all
                      </button>
                    )}
                  </>
                ) : (
                  <span className="history-empty">No predictions</span>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {viewAllEpisode && viewAllAgg && (
        <AdminUI.Modal
          title={viewAllEpisode.isPreSeason
            ? "Pre-season: predicted Traitors"
            : `Episode ${viewAllEpisode.episodeNumber}: ${viewAllEpisode.isFinale ? "predicted final order" : "predicted to go home"}`}
          onClose={() => setViewAllEpisodeId(null)}
          size="lg"
        >
          <div className="insights-view-all-body">
            {renderBars(viewAllEpisode, viewAllAgg)}
          </div>
        </AdminUI.Modal>
      )}
    </section>
  );
};

export default PredictionInsights;
