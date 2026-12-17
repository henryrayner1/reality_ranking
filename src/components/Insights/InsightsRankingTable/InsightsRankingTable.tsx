import { Fragment, useEffect, useRef } from "react";
import { Tooltip } from "react-tooltip";
import "react-tooltip/dist/react-tooltip.css";
import { ShowFormats, type Contestant, type EliminationEntry, type InsightsResponse, type RankType, type Season, type Show } from "../../../utils/Constants";
import TeamShareBar from "../TeamShareBar/TeamShareBar";
import ContestantIcon from "../../ContestantIcon/ContestantIcon";
import { formatEpisodeHeading } from "../../../utils/episodeRankability";
import { getEliminatedThrough, placeFinalistsFirst } from "../../../utils/util";
import PageLoading from "../../PageLoading/PageLoading";

interface InsightsRankingTableProps {
  currSeason: Season | null;
  currShow: Show | null;
  favoriteInsights: InsightsResponse | null;
  winnerInsights: InsightsResponse | null;
  eliminations: EliminationEntry[];
  rankingType: RankType;
  setRankingType: (type: RankType) => void;
  loadingFlag: boolean;
}

// Sorts contestants by their averaged position (ascending — lower is better)
// into rank-ordered rows, tie-breaking by name for a deterministic order.
// Contestants with no data for an unrelated reason (no submissions that
// episode / ever) sort to the bottom and render as blank cells rather than
// being force-placed. Contestants missing only because they were eliminated
// before anyone had a chance to rank them (eliminationBackfillIds, already
// ordered most-recently-eliminated first) are appended below that instead of
// vanishing from the table entirely.
const buildRankColumn = (
  items: { contestantId: string; value: number | null }[],
  contestantsById: Record<string, Contestant>,
  rowCount: number,
  eliminationBackfillIds: string[] = []
): (string | null)[] => {
  const withData = items
    .filter((i) => i.value !== null)
    .sort((a, b) => {
      if (a.value !== b.value) return (a.value as number) - (b.value as number);
      const nameA = contestantsById[a.contestantId]?.name ?? "";
      const nameB = contestantsById[b.contestantId]?.name ?? "";
      return nameA.localeCompare(nameB);
    })
    .map((i) => i.contestantId);

  const column: (string | null)[] = [...withData, ...eliminationBackfillIds];
  while (column.length < rowCount) column.push(null);
  return column.slice(0, rowCount);
};

// Contestants eliminated as of a given episode who don't already have an
// entry in `presentIds` — most-recently-eliminated first, tie-broken by name,
// matching the elimination-bucket ordering convention used elsewhere (e.g.
// buildPastRankingColumn on the Ranking page).
const getEliminationBackfillIds = (
  eliminationByContestant: Map<string, { episodeNumber: number; eliminationType: string; placement?: number | null }>,
  contestantsById: Record<string, Contestant>,
  presentIds: Set<string>,
  asOfEpisodeNumber: number
): string[] =>
  Array.from(eliminationByContestant.entries())
    .filter(([id, elim]) => elim.episodeNumber <= asOfEpisodeNumber && !presentIds.has(id))
    .sort(([idA, elimA], [idB, elimB]) => {
      if (elimA.episodeNumber !== elimB.episodeNumber) return elimB.episodeNumber - elimA.episodeNumber;
      const nameA = contestantsById[idA]?.name ?? "";
      const nameB = contestantsById[idB]?.name ?? "";
      return nameA.localeCompare(nameB);
    })
    .map(([id]) => id);

const InsightsRankingTable = (props: InsightsRankingTableProps) => {
  const { currSeason, currShow, rankingType, setRankingType, loadingFlag } = props;
  const insights = rankingType === "FAVORITE" ? props.favoriteInsights : props.winnerInsights;

  // Scrolled to the far right on load/whenever the episode columns change,
  // matching RankingComponent2's .ranking-grid behavior — an overflowing
  // grid defaults to showing the most recent episode/day instead of the
  // first. Declared unconditionally (before the loading/placeholder early
  // returns below) since hooks can't be called conditionally; a no-op via
  // the gridRef null-check on renders where the grid itself isn't mounted.
  const gridRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (loadingFlag) return;
    const grid = gridRef.current;
    if (!grid) return;
    grid.scrollLeft = grid.scrollWidth;
  }, [loadingFlag, currSeason?.id, insights?.episodes?.length, currSeason?.contestants?.length]);

  const contestantsById: Record<string, Contestant> = {};
  (currSeason?.contestants ?? []).forEach((c) => { contestantsById[c.id] = c; });

  const eliminationByContestant = new Map<string, { episodeNumber: number; eliminationType: string; placement?: number | null }>();
  props.eliminations.forEach((e: any) => {
    eliminationByContestant.set(e.contestantId, {
      episodeNumber: e.episode?.episodeNumber ?? 0,
      eliminationType: e.eliminationType,
      placement: e.placement,
    });
  });

  // Final placements decided at or before an episode (i.e. in the finale).
  const placementsAsOf = (episodeNumber: number) => {
    const placements = new Map<string, number>();
    eliminationByContestant.forEach((elim, id) => {
      if (elim.placement != null && elim.episodeNumber <= episodeNumber) placements.set(id, elim.placement);
    });
    return placements;
  };
  const getContestantName = (id: string) => contestantsById[id]?.name ?? "";

  // Greyed from the episode after they went home in Favorite (they're still
  // ranked in that episode), from that same episode in Winner — the same
  // getEliminatedThrough rule as the Ranking page.
  const isEliminatedByEpisode = (contestantId: string, episodeNumber: number) => {
    const elim = eliminationByContestant.get(contestantId);
    return !!elim && elim.episodeNumber <= getEliminatedThrough(rankingType, episodeNumber);
  };

  const rankTypeTabs = (
    <div className="insights-tabs">
      <div
        className={`insights-tab${rankingType === "FAVORITE" ? " insights-tab-active" : ""}`}
        onClick={() => setRankingType("FAVORITE")}
        data-tooltip-id="insights-rank-type-tooltip"
        data-tooltip-content="Average of everyone's favorite-to-least-favorite rankings"
      >Favorite</div>
      <div
        className={`insights-tab${rankingType === "WINNER" ? " insights-tab-active" : ""}`}
        onClick={() => setRankingType("WINNER")}
        data-tooltip-id="insights-rank-type-tooltip"
        data-tooltip-content="Average of everyone's predicted-winner rankings"
      >Winner</div>
      <Tooltip id="insights-rank-type-tooltip" positionStrategy="fixed" style={{ maxWidth: "14rem" }} />
    </div>
  );

  const loadingPanel = (
    <div className="insights-panel">
      <PageLoading />
    </div>
  );

  if (loadingFlag) return loadingPanel;

  const rowCount = currSeason?.contestants.length ?? 0;

  // No season at all (a show with zero seasons) gets the same placeholder as
  // an empty one, like the Ranking page — Insights.tsx already falls back to
  // the show's current/last season, so a null season here never means "still
  // loading" and must not render the spinner forever.
  if (!currSeason || rowCount === 0) {
    return (
      <div className="insights-panel">
        {rankTypeTabs}
        <p className="insights-placeholder">No contestants have been added to this season yet.</p>
      </div>
    );
  }

  if (!insights) return loadingPanel;

  // Nobody can rank the finale (rankings close at the season's end date), so
  // it has no insights entry of its own. Add it whenever finalists have been
  // placed, so the results still get a column.
  const finaleOnlyEpisodes = new Map<string, number>();
  props.eliminations.forEach((e) => {
    if (e.placement != null && e.episode && !insights.episodes.some((ep) => ep.episodeId === e.episodeId)) {
      finaleOnlyEpisodes.set(e.episodeId, e.episode.episodeNumber);
    }
  });
  const sortedEpisodes = [
    ...insights.episodes.map((episode) => ({ ...episode, isFinaleOnly: false })),
    ...[...finaleOnlyEpisodes].map(([episodeId, episodeNumber]) => ({ episodeId, episodeNumber, isBackfilled: false, isFinaleOnly: true, contestantAverages: [] })),
  ].sort((a, b) => a.episodeNumber - b.episodeNumber);
  const latestEpisodeNumber = sortedEpisodes[sortedEpisodes.length - 1]?.episodeNumber;

  if (sortedEpisodes.length === 0) {
    return (
      <div className="insights-panel">
        {rankTypeTabs}
        <p className="insights-placeholder">No rankings have been submitted for this season yet.</p>
      </div>
    );
  }

  // Tracks the most recent real (non-backfilled) day's rank order as
  // sortedEpisodes is walked in chronological order below, so a gap day
  // (Episode.isBackfilled) — which never has real submitted rankings, since
  // ranking creation rejects it server-side — can carry that order forward
  // into its own locked column instead of falling back to an unrelated
  // alphabetical roster order.
  let lastRealOrder: string[] = [];

  const episodeColumns = sortedEpisodes.map((episode) => {
    const placements = placementsAsOf(episode.episodeNumber);
    if (episode.isFinaleOnly) {
      // A results column: placed finalists, then anyone somehow still in
      // (carried-over order), then everyone who has gone home, most recent
      // first (A-Z within an episode), like the Ranking page's finale column.
      // Carrying the last ranked episode's order for everyone would leave
      // that episode's leavers mixed in among the finale's.
      const goneBy = (id: string) => (eliminationByContestant.get(id)?.episodeNumber ?? Infinity) <= episode.episodeNumber;
      const placedIds = placeFinalistsFirst([...placements.keys()], placements, getContestantName);
      const stillIn = (lastRealOrder.length > 0 ? lastRealOrder : Object.keys(contestantsById)).filter((id) => !placements.has(id) && !goneBy(id));
      const goneIds = getEliminationBackfillIds(eliminationByContestant, contestantsById, new Set([...placedIds, ...stillIn]), episode.episodeNumber);
      const contestantIds: (string | null)[] = [...placedIds, ...stillIn, ...goneIds].slice(0, rowCount);
      while (contestantIds.length < rowCount) contestantIds.push(null);
      return {
        episodeNumber: episode.episodeNumber,
        isBackfilled: false,
        isFinaleOnly: true,
        placements,
        backfillIds: new Set<string>(),
        contestantIds,
      };
    }
    if (episode.isBackfilled) {
      const carriedOrder = lastRealOrder.length > 0
        ? lastRealOrder
        : Object.keys(contestantsById).sort((a, b) => (contestantsById[a]?.name ?? "").localeCompare(contestantsById[b]?.name ?? ""));
      const carriedItems = carriedOrder.map((id, index) => ({ contestantId: id, value: index }));
      return {
        episodeNumber: episode.episodeNumber,
        isBackfilled: true,
        isFinaleOnly: false,
        placements,
        backfillIds: new Set<string>(),
        contestantIds: placeFinalistsFirst(buildRankColumn(carriedItems, contestantsById, rowCount), placements, getContestantName),
      };
    }
    const presentIds = new Set(episode.contestantAverages.map((ca) => ca.contestantId));
    const backfillIds = getEliminationBackfillIds(eliminationByContestant, contestantsById, presentIds, episode.episodeNumber);
    const contestantIds = buildRankColumn(
      episode.contestantAverages.map((ca) => ({ contestantId: ca.contestantId, value: ca.averagePosition })),
      contestantsById,
      rowCount,
      backfillIds
    );
    lastRealOrder = contestantIds.filter((id): id is string => id !== null);
    return {
      episodeNumber: episode.episodeNumber,
      isBackfilled: false,
      isFinaleOnly: false,
      placements,
      // Backfilled entries have no real ranking data for this episode — they're
      // shown only because the contestant was already eliminated by this point —
      // so they should always render grayed, regardless of isEliminatedByEpisode's
      // usual "next episode onward" threshold for contestants with real data.
      backfillIds: new Set(backfillIds),
      contestantIds: placeFinalistsFirst(contestantIds, placements, getContestantName),
    };
  });

  // Unlike per-episode contestantAverages (which omits a contestant entirely
  // if they have no submissions that episode), the backend's overall array
  // has one entry per roster contestant always, with overallAveragePosition
  // left null for anyone with no data at all — so "present" here means having
  // a non-null value, not just an entry.
  const overallPresentIds = new Set(
    insights.overall.filter((o) => o.overallAveragePosition !== null).map((o) => o.contestantId)
  );
  const overallColumn = buildRankColumn(
    insights.overall.map((o) => ({ contestantId: o.contestantId, value: o.overallAveragePosition })),
    contestantsById,
    rowCount,
    getEliminationBackfillIds(eliminationByContestant, contestantsById, overallPresentIds, Infinity)
  );

  // The Traitors' Winner rankings also pick a winning team; the averages
  // above mix that in with each team's own order, so the team question gets
  // its own section under the grid.
  const teamEpisodes = currShow?.format === ShowFormats.TRAITORS && rankingType === "WINNER"
    ? insights.episodes.filter((e) => e.teamVotes && e.teamVotes.FAITHFUL + e.teamVotes.TRAITOR > 0)
    : [];
  const teamSection = teamEpisodes.length > 0 && (
    <section className="insights-team-section" aria-label="Predicted winning team, by episode">
      <h3 className="insights-team-title">Predicted winning team, by episode</h3>
      <ul className="insights-team-list">
        {teamEpisodes.map((e) => {
          const total = e.teamVotes!.FAITHFUL + e.teamVotes!.TRAITOR;
          return (
            <li key={e.episodeId} className="insights-team-row">
              <span className="insights-team-episode">{currShow?.rankingMode === "DAILY" ? "Day" : "Episode"} {e.episodeNumber}</span>
              <TeamShareBar compact shares={{ FAITHFUL: e.teamVotes!.FAITHFUL / total, TRAITOR: e.teamVotes!.TRAITOR / total }} />
            </li>
          );
        })}
      </ul>
    </section>
  );

  return (
    <div className="insights-panel">
      {rankTypeTabs}
      <div className="insights-grid-wrapper">
        {/* Overlaid on top of the scrolling grid (not part of its scroll
            content), so it stays centered within whatever's currently
            visible without tracking scroll position — same trick as
            RankingComponent2's .episode-title-overlay. The in-grid heading
            below is left empty on purpose; this is the only place the
            label's text actually renders. */}
        <div className="insights-episode-title-overlay">{currShow?.rankingMode === "DAILY" ? "Day" : "Episode"}</div>
        <div
          className="insights-grid"
          ref={gridRef}
          style={{
            // An extra spacer column sits between the episode columns and AVG.
            // With few episodes, the "Episode"/"Day" title (spanning only the
            // episode columns) has barely 2.5rem to work with and crowds
            // right up against AVG — the title spans into this spacer too, so
            // it always has room to breathe regardless of episode count. It's
            // a minmax(1.5rem, 1fr) rather than a fixed 1.5rem so it also
            // absorbs whatever width .insights-panel's align-items: stretch
            // forces onto this grid beyond its own natural content width
            // (e.g. from the Favorite/Winner tab row above being wider than a
            // 1-2 episode grid) — without a flexible track to soak that up,
            // it used to render as dead space to the right of AVG instead.
            gridTemplateColumns: `repeat(${sortedEpisodes.length + 1}, 2.5rem) minmax(1.5rem, 1fr) 2.5rem`,
            gridTemplateRows: `1fr 1.25rem repeat(${rowCount}, 1fr)`,
          }}
        >
          <div className="insights-grid-heading rank-column-cell">Rank</div>
          <div className="insights-episode-heading rank-column-cell rank-spacer"></div>
          {Array.from({ length: rowCount }, (_, index) => (
            <div key={`rank-${index}`} className="insights-grid-item rank-column-cell">{index + 1}</div>
          ))}

          {sortedEpisodes.length > 0 && (
            <div className="insights-grid-heading" style={{ gridColumn: `span ${sortedEpisodes.length + 1}` }}></div>
          )}
          {episodeColumns.map((episode) => (
            <Fragment key={`episode-${episode.episodeNumber}`}>
              <div className="insights-episode-heading">{formatEpisodeHeading(episode.episodeNumber)}</div>
              {episode.contestantIds.map((contestantId, rowIndex) => (
                <div key={`episode-${episode.episodeNumber}-cell-${rowIndex}`} className="insights-cell">
                  {contestantId && (
                    <ContestantIcon
                      name={contestantsById[contestantId]?.name ?? ""}
                      photoUrl={contestantsById[contestantId]?.photoUrl}
                      id={contestantId}
                      isActive={false}
                      isEliminated={episode.placements.has(contestantId)
                        ? false
                        : episode.isFinaleOnly
                          // Everyone else left by the finale was eliminated by now.
                          ? (eliminationByContestant.get(contestantId)?.episodeNumber ?? Infinity) <= episode.episodeNumber
                          : episode.isBackfilled
                            ? isEliminatedByEpisode(contestantId, episode.episodeNumber)
                            : (episode.backfillIds.has(contestantId) || isEliminatedByEpisode(contestantId, episode.episodeNumber))}
                      // A carried-over column isn't a real submission, but a placement is a real result.
                      dimmed={(episode.isBackfilled || episode.isFinaleOnly) && !episode.placements.has(contestantId)}
                      placement={episode.placements.get(contestantId)}
                      season={currSeason}
                      show={currShow}
                      episodeNumber={episode.episodeNumber}
                    />
                  )}
                </div>
              ))}
            </Fragment>
          ))}

          {/* Explicitly claims the spacer column's remaining rows so
              auto-placement can't slot the AVG heading or overall column into
              them instead — same deterministic-count approach as every other
              column here. */}
          <div className="insights-episode-heading"></div>
          {Array.from({ length: rowCount }, (_, index) => (
            <div key={`spacer-cell-${index}`} className="insights-cell" />
          ))}

          <div className="insights-grid-heading insights-overall-heading avg-column-cell" style={{ gridColumn: "span 1", justifyContent: "center" }}>AVG</div>
          <div className="insights-episode-heading avg-column-cell rank-spacer" style={{ justifyContent: "center"}}></div>
          {overallColumn.map((contestantId, rowIndex) => (
            <div key={`overall-cell-${rowIndex}`} className="insights-cell insights-overall-cell avg-column-cell">
              {contestantId && (
                <ContestantIcon
                  name={contestantsById[contestantId]?.name ?? ""}
                  photoUrl={contestantsById[contestantId]?.photoUrl}
                  id={contestantId}
                  isActive={false}
                  // A placed finalist wasn't eliminated, so stays in colour here too.
                  isEliminated={eliminationByContestant.has(contestantId) && eliminationByContestant.get(contestantId)?.placement == null}
                  season={currSeason}
                  show={currShow}
                  // Their team as of the latest episode shown.
                  episodeNumber={latestEpisodeNumber}
                />
              )}
            </div>
          ))}
        </div>
      </div>
      {teamSection}
    </div>
  );
};

export default InsightsRankingTable;
