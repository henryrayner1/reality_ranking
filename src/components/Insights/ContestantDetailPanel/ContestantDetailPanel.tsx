import { Dropdown } from "react-bootstrap";
import { type EliminationEntry, type InsightsResponse, type PredictionInsightsEpisode, type Season, type Show } from "../../../utils/Constants";
import { getPredictedPlacementFor, getPredictionRanksFor } from "../../../utils/predictions";
import { formatPlacement, getTeamAsOf } from "../../../utils/util";
import ContestantPhoto from "../../ContestantPhoto/ContestantPhoto";
import PageLoading from "../../PageLoading/PageLoading";
import ContestantTrendChart from "../ContestantTrendChart/ContestantTrendChart";

interface ContestantDetailPanelProps {
  currSeason: Season | null;
  currShow: Show | null;
  favoriteInsights: InsightsResponse | null;
  winnerInsights: InsightsResponse | null;
  eliminations: EliminationEntry[];
  selectedContestantId: string | null;
  setSelectedContestantId: (id: string) => void;
  // Aggregate prediction totals for the chart's "predicted to go home" line;
  // null hides the line (e.g. under My Submissions).
  predictionInsights?: PredictionInsightsEpisode[] | null;
  loadingFlag: boolean;
}

// How a contestant left, for the detail header's badge. Traitors winners say
// which team they won with, and Murdered/Banished keep their own wording.
const LEFT_BY: Record<string, string> = { MURDERED: "Murdered", BANISHED: "Banished" };

const ContestantDetailPanel = (props: ContestantDetailPanelProps) => {
  const { currSeason, currShow, favoriteInsights, winnerInsights, loadingFlag } = props;

  if (loadingFlag) {
    return <PageLoading />;
  }

  // A show with no seasons (or a season with no contestants) has nothing to
  // list — not "still loading", see InsightsRankingTable's matching check.
  if (!currSeason || currSeason.contestants.length === 0) {
    return <p className="insights-placeholder">No contestants have been added to this season yet.</p>;
  }

  const eliminationByContestant = new Map<string, { episodeNumber: number; eliminationType: string; placement?: number | null; tiedCount?: number }>();
  props.eliminations.forEach((e: any) => {
    eliminationByContestant.set(e.contestantId, {
      episodeNumber: e.episode?.episodeNumber ?? 0,
      eliminationType: e.eliminationType,
      placement: e.placement,
      // Finalists sharing this placement, e.g. co-runners-up ("2nd/3rd").
      tiedCount: e.placement != null ? props.eliminations.filter((o: any) => o.placement === e.placement).length : undefined,
    });
  });
  // A finalist with a final placement wasn't eliminated, so isn't greyed out.
  const isEliminated = (contestantId: string) =>
    eliminationByContestant.has(contestantId) && eliminationByContestant.get(contestantId)?.placement == null;

  const sortedContestants = [...currSeason.contestants].sort((a, b) => a.name.localeCompare(b.name));
  const selected = sortedContestants.find((c) => c.id === props.selectedContestantId) ?? null;
  const selectedEliminationInfo = selected ? eliminationByContestant.get(selected.id) ?? null : null;

  const eliminationBadgeText = (
    contestant: (typeof sortedContestants)[number],
    info: { episodeNumber: number; eliminationType: string; placement?: number | null; tiedCount?: number }
  ) => {
    if (info.placement != null) {
      const team = info.placement === 1 ? getTeamAsOf(contestant, info.episodeNumber, currSeason) : null;
      const result = info.placement === 1
        ? (team ? `Won as a ${team === "TRAITOR" ? "Traitor" : "Faithful"}` : "Winner")
        : `${formatPlacement(info.placement, info.tiedCount)} place`;
      return `${result} · Episode ${info.episodeNumber}`;
    }
    return `${LEFT_BY[info.eliminationType] ?? "Eliminated"} Episode ${info.episodeNumber}`;
  };

  const thumb = (contestant: (typeof sortedContestants)[number]) => (
    <ContestantPhoto
      name={contestant.name}
      photoUrl={contestant.photoUrl}
      isEliminated={isEliminated(contestant.id)}
      placement={eliminationByContestant.get(contestant.id)?.placement}
      season={currSeason}
      show={currShow}
      className="insights-contestant-thumb"
    />
  );

  return (
    <div className="insights-two-pane">
      <div className="contestant-list">
        {sortedContestants.map((contestant) => (
          <div
            key={contestant.id}
            className={`contestant-list-item${contestant.id === props.selectedContestantId ? ' contestant-list-item-active' : ''}`}
            onClick={() => props.setSelectedContestantId(contestant.id)}
          >
            {thumb(contestant)}
            <span>{contestant.name}</span>
          </div>
        ))}
      </div>

      <div className="contestant-detail-panel">
        {/* Mobile only (Insights.css): replaces the contestant list above,
            which takes too much vertical space when stacked. */}
        <Dropdown className="contestant-dropdown">
          <Dropdown.Toggle variant="" id="contestant-detail-dropdown" className="custom-button contestant-dropdown-toggle">
            {selected && thumb(selected)}
            <span className="truncate min-w-0 flex-1 text-left">{selected?.name ?? "Select a contestant"}</span>
          </Dropdown.Toggle>
          <Dropdown.Menu className="contestant-dropdown-menu">
            {sortedContestants.map((contestant) => (
              <Dropdown.Item
                key={contestant.id}
                active={contestant.id === props.selectedContestantId}
                onClick={() => props.setSelectedContestantId(contestant.id)}
                className="contestant-dropdown-item"
              >
                {thumb(contestant)}
                <span>{contestant.name}</span>
              </Dropdown.Item>
            ))}
          </Dropdown.Menu>
        </Dropdown>
        {!selected || !favoriteInsights || !winnerInsights ? (
          <p className="insights-placeholder">Select a contestant to view their insights.</p>
        ) : (
          <>
            <div className="contestant-detail-header">
              <ContestantPhoto
                name={selected.name}
                photoUrl={selected.photoUrl}
                isEliminated={isEliminated(selected.id)}
                placement={selectedEliminationInfo?.placement}
                season={currSeason}
                show={currShow}
                className="contestant-detail-photo"
              />
              <div>
                <div className="contestant-detail-name">{selected.name}</div>
                {selectedEliminationInfo && (
                  <div className="elimination-badge">
                    {eliminationBadgeText(selected, selectedEliminationInfo)}
                  </div>
                )}
              </div>
            </div>
            <ContestantTrendChart
              contestantId={selected.id}
              favoriteInsights={favoriteInsights}
              winnerInsights={winnerInsights}
              contestantCount={currSeason.contestants.length}
              eliminations={props.eliminations}
              eliminationInfo={selectedEliminationInfo}
              predictionRanks={props.predictionInsights ? getPredictionRanksFor(selected.id, currSeason, props.predictionInsights) : undefined}
              predictedPlacement={props.predictionInsights ? getPredictedPlacementFor(selected.id, currSeason, props.predictionInsights) : undefined}
              finaleEpisodeNumber={
                // A Traitors finale predicts a team, so it has no "Predicted
                // finish" diamond to keep room for on the axis.
                props.predictionInsights?.find((p) => p.isFinale && p.predictorCount > 0 && !p.teamVotes)?.episodeNumber
              }
            />
          </>
        )}
      </div>
    </div>
  );
};

export default ContestantDetailPanel;
