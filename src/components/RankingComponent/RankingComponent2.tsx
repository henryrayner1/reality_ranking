import { AccountTypes, ShowFormats, type Contestant, type Episode, type Ranking, type RankType } from "../../utils/Constants";
import { useEffect, useRef, useState } from "react";
import { useSelector } from "react-redux";
import { buildPastRankingColumn, getEliminatedThrough, getEliminationOrder, submitRankings, updateRanking } from "../../utils/util";
import * as AdminUI from "../../utils/AdminComponents";
import EpisodeComponent from "../Episode/Episode";
import ContestantIcon from "../ContestantIcon/ContestantIcon";
import ContestantSelect from "../ContestantSelect/ContestantSelect";
import './RankingComponent.css';
import SubmitRankingsModal from "../modals/SubmitRankingsModal/SubmitRankingsModal";
import { Tooltip } from "react-tooltip";
import "react-tooltip/dist/react-tooltip.css";
import ShowSelect from "../ShowSelect/ShowSelect";
import { useNavigate, useParams } from "react-router-dom";
import { isRankableNow, getTodayDayKey, isSeasonEnded, isPreSeasonVisible, isPreSeasonOpen, formatEpisodeHeading, getFinaleEpisode, isFinaleResultsPending, getCurrentSeason } from "../../utils/episodeRankability";
import RankingCountdown from "../RankingCountdown/RankingCountdown";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEliminations, useShows, useShowTree, useUserRankings, userRankingsQueryKey } from "../../hooks/queries";
import { slugifyShowName } from "../../utils/slug";
import PageLoading from "../PageLoading/PageLoading";

const emptyActiveEpisodesByType = (): Record<RankType, Set<string>> => ({
  FAVORITE: new Set<string>(),
  WINNER: new Set<string>(),
});

const emptyActiveOrdersByType = (): Record<RankType, Record<string, string[]>> => ({
  FAVORITE: {},
  WINNER: {},
});

const RankingComponent2 = () => {
  // Kept separate per RankType (rather than one shared Set/order map) so
  // switching the Favorite/Winner tab no longer discards which episodes are
  // active or the in-progress drag order the user built up for them.
  const [activeEpisodesByType, setActiveEpisodesByType] = useState<Record<RankType, Set<string>>>(emptyActiveEpisodesByType());
  const [activeOrdersByType, setActiveOrdersByType] = useState<Record<RankType, Record<string, string[]>>>(emptyActiveOrdersByType());
  const [submitModalDisplayFlag, setSubmitModalDisplayFlag] = useState(false);
  const [rankingType, setRankingType] = useState<RankType>("FAVORITE");
  const [favoriteRankings, setFavoriteRankings] = useState<Ranking[]>([]);
  const [winnerRankings, setWinnerRankings] = useState<Ranking[]>([]);
  const [pastRankings, setPastRankings] = useState<Ranking[]>([]);
  const [pastRankingForType, setPastRankingForType] = useState<Ranking[]>([]);
  // Highlights one contestant's icon across every already-submitted (past
  // rankings) column by dimming everyone else's; null = no highlight ("All
  // Contestants").
  const [selectedContestantId, setSelectedContestantId] = useState<string | null>(null);
  // Admin-only: the submitted ranking currently being re-ordered in place
  // (its column renders as a draggable EpisodeComponent), with its draft order.
  const [editingRanking, setEditingRanking] = useState<{ id: string; episodeNumber: number; order: string[] } | null>(null);

  // Scrolled to the far right on load/whenever the episode columns change,
  // so an overflowing grid (see .ranking-grid's overflow-x:auto, RankingComponent.css)
  // defaults to showing the most recent episode instead of episode 1.
  const gridRef = useRef<HTMLDivElement>(null);

  const { showSlug } = useParams<{ showSlug: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const user = useSelector((state: any) => state.user.value);
  const isAdmin = user?.accountType === AccountTypes.ADMIN;

  const { data: shows = [] } = useShows();
  const showId = shows.find(s => slugifyShowName(s.name) === showSlug)?.id;
  const currShowTree = useShowTree(showId);
  const currShow = currShowTree.data;

  const currSeason = getCurrentSeason(currShow);
  const hasRankableSeason = !!currSeason?.episodes?.length;

  const userRankingsQuery = useUserRankings(user?.id);
  const eliminationsQuery = useEliminations(!!user?.id);
  const allUserRankings = userRankingsQuery.data ?? null;
  const eliminations = eliminationsQuery.data ?? [];

  const loadingFlag = currShowTree.isLoading ||
    (!!user && hasRankableSeason && (userRankingsQuery.isLoading || eliminationsQuery.isLoading));

  // Only episodes whose airDate + assumed runtime has already passed are
  // rankable. Sorted explicitly since the API doesn't guarantee episode
  // order, so grid columns always render left-to-right in air order.
  const seasonEnded = isSeasonEnded(currSeason);

  // Between the finale starting (rankings close at the season's end date) and
  // its results being logged, the finale column shows its remaining
  // contestants as "pending" rather than a faded carried-over order. It's
  // shown from the start of the finale instead of an hour in, since nobody
  // can rank it anyway.
  const finalePending = isFinaleResultsPending(currSeason);
  const finaleEpisodeId = getFinaleEpisode(currSeason)?.id;

  // The pre-season column (episodeNumber 0, so it sorts first) shows from the
  // season's startDate on; it locks once the first episode airs (see the
  // preSeasonLocked check in the grid). The Traitors has no pre-season Winner
  // column: nobody knows the teams yet (the server refuses one too).
  const noPreSeasonWinner = currShow?.format === ShowFormats.TRAITORS && rankingType === "WINNER";
  const rankableEpisodes = [...(currSeason?.episodes ?? [])]
    .filter((episode) => episode.isPreSeason
      ? isPreSeasonVisible(currSeason) && !noPreSeasonWinner
      : isRankableNow(episode, currShow?.rankingMode ?? "EPISODE") || (finalePending && episode.id === finaleEpisodeId))
    .sort((a, b) => a.episodeNumber - b.episodeNumber);

  // eliminations is fetched once per user across every show/season (see
  // ensureEliminationsLoaded above), so raw episodeNumber comparisons collide
  // across shows — nearly every show has an "episode 1". Scope to the season
  // actually being displayed before it's used for any threshold logic.
  const currentSeasonEliminations = eliminations.filter((e) => e.seasonId === currSeason?.id);

  const activeEpisodes = activeEpisodesByType[rankingType];

  const submitRankingsMutation = useMutation({
    mutationFn: submitRankings,
    // Awaited by handleSubmit so the submitted episodes have already moved
    // into pastRankingForType (no longer draggable) by the time the modal
    // reports success.
    onSuccess: () => queryClient.invalidateQueries({ queryKey: userRankingsQueryKey(user?.id) }),
  });

  // Saves an admin's edit to a past ranking. Insights' averages are refetched
  // too, since they're built from these rankings.
  const updateRankingMutation = useMutation({
    mutationFn: updateRanking,
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: userRankingsQueryKey(user?.id) }),
        queryClient.invalidateQueries({ queryKey: ["rankingsInsights"] }),
      ]);
      setEditingRanking(null);
    },
  });

  useEffect(() => {
    if (!allUserRankings || !currSeason?.id) { setPastRankings([]); return; }
    setPastRankings(allUserRankings.filter((r: Ranking) => r.episode?.seasonId === currSeason.id));
  }, [allUserRankings, currSeason?.id]);

  useEffect(() => {
    setPastRankingForType(rankingType === "FAVORITE" ? favoriteRankings : winnerRankings);
    setEditingRanking(null);
  }, [rankingType]);

  // activeEpisodesByType/activeOrdersByType hold episode ids (and their
  // in-progress drag order) from whichever show was previously selected —
  // without this, switching shows leaves stale ids behind, and
  // rankableEpisodes.find(...) for them comes up empty, showing an
  // "Active Week"/remove-button chip with no episode number. Switching the
  // Favorite/Winner tab, on the other hand, deliberately does NOT reset
  // these anymore — each RankType keeps its own independent active set/order
  // so in-progress rankings survive tab switches.
  useEffect(() => {
    setActiveEpisodesByType(emptyActiveEpisodesByType());
    setActiveOrdersByType(emptyActiveOrdersByType());
    setEditingRanking(null);
  }, [currShow?.id]);

  useEffect(() => {
    setSelectedContestantId(null);
  }, [currSeason?.id]);

  useEffect(() => {
    setFavoriteRankings(pastRankings.filter((r) => r.type === "FAVORITE").sort());
    setWinnerRankings(pastRankings.filter((r) => r.type === "WINNER"));
  }, [pastRankings]);

  useEffect(() => {
    if (rankingType === "FAVORITE") {
      setPastRankingForType(favoriteRankings);
    } else {
      setPastRankingForType(winnerRankings);
    }
  },[favoriteRankings, winnerRankings]);

  // Runs on the render where the grid first becomes visible (loadingFlag
  // flips false) and again whenever the column count changes (new episode
  // airs), rather than on every render — gridRef.current is null on any
  // render where the grid isn't mounted (still loading, or the "no
  // contestants/episodes yet" placeholder is showing instead).
  useEffect(() => {
    if (loadingFlag) return;
    const grid = gridRef.current;
    if (!grid) return;
    grid.scrollLeft = grid.scrollWidth;
  }, [loadingFlag, currSeason?.id, rankableEpisodes.length, currSeason?.contestants?.length]);

  if (loadingFlag) {
    return (
      <div className="rankings-page">
        <h1 className="font-bold text-gray-800 page-header">Ranking Page</h1>
        <PageLoading fullPage />
      </div>
    );
  }

  const removeActiveEpisode = (episodeId: string) => {
    setActiveEpisodesByType((prev) => {
      const newSet = new Set(prev[rankingType]);
      newSet.delete(episodeId);
      return { ...prev, [rankingType]: newSet };
    });
    // Explicit removal (vs. just switching tabs) discards progress — a
    // future re-activation should reseed from the last submitted ranking
    // rather than resuming wherever this one left off.
    setActiveOrdersByType((prev) => {
      const { [episodeId]: _removed, ...rest } = prev[rankingType];
      return { ...prev, [rankingType]: rest };
    });
  };

  const handleSubmit = async () => {
    // Submits active episodes for both Favorite and Winner, not just the
    // currently viewed rankingType — the submit action isn't scoped to the
    // tab in view.
    const rankingsList = (Object.keys(activeEpisodesByType) as RankType[]).flatMap((type) =>
      Array.from(activeEpisodesByType[type]).map((episodeId) => ({
        userId: user.id,
        episodeId,
        rankings: activeOrdersByType[type][episodeId] ?? [],
        type,
      }))
    );
    await submitRankingsMutation.mutateAsync(rankingsList);
    setActiveEpisodesByType(emptyActiveEpisodesByType());
    setActiveOrdersByType(emptyActiveOrdersByType());
  };

  const checkPastRankings = (episodeId) => {
    const hit = pastRankingForType.find((r) => r.episodeId === episodeId);
    return hit ?? null;
  }

  const checkSubmitDisabled = () => {
    // An episode activated before the season's end can't be submitted once
    // it has passed.
    if (seasonEnded) return true;
    // handleSubmit submits active episodes across both RankTypes, so the
    // button must stay enabled if either type has pending active episodes —
    // not just whichever tab is currently in view.
    return Object.values(activeEpisodesByType).every((set) => set.size === 0);
  }

  const getLastRankingNames = (episodeId: number) => {
    const pastFavRankings = favoriteRankings.filter((ranking) => ranking.episode?.episodeNumber < episodeId);
    const pastWinnerRankings = winnerRankings.filter((ranking) => ranking.episode?.episodeNumber < episodeId);
    const lastRanking = rankingType=="FAVORITE" ? pastFavRankings[pastFavRankings.length-1] : pastWinnerRankings[pastWinnerRankings.length-1];
    const currentContestantIds = [...(currSeason?.contestants ?? [])]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map(contestant => contestant.id);
    if (lastRanking) {
      const orderedIds = lastRanking.contestantIds;
      // Contestants added to the season after this ranking was submitted
      // won't be in orderedIds — append them so they're still rankable
      // instead of silently disappearing from every future episode.
      const newContestantIds = currentContestantIds.filter(id => !orderedIds.includes(id));
      return [...orderedIds, ...newContestantIds];
    }
    return currentContestantIds;
  }

  const getContestantName = (contestantId: string) =>
    currSeason?.contestants?.find((c) => c.id === contestantId)?.name ?? "";

  const getContestantPhotoUrl = (contestantId: string) =>
    currSeason?.contestants?.find((c) => c.id === contestantId)?.photoUrl;

  // Contestants eliminated as of this episode for the tab in view,
  // most-recently-eliminated first — locked at the bottom of an active
  // episode's column. Favorite still ranks whoever goes home this episode
  // (getEliminatedThrough); Winner locks them at the bottom straight away.
  const getEpisodeEliminatedIds = (episode: Episode) =>
    getEliminationOrder(currentSeasonEliminations, getEliminatedThrough(rankingType, episode.episodeNumber), getContestantName).reverse();

  const activateEpisode = (episode: Episode) => {
    setActiveEpisodesByType((prev) => {
      const newSet = new Set(prev[rankingType]);
      newSet.add(episode.id);
      return { ...prev, [rankingType]: newSet };
    });
    setActiveOrdersByType((prev) => {
      // Already has an in-progress order for this type (e.g. re-activated
      // after just switching tabs) — leave it alone instead of reseeding.
      if (prev[rankingType][episode.id]) return prev;
      const elimIds = getEpisodeEliminatedIds(episode);
      const seedOrder = getLastRankingNames(episode.episodeNumber).filter((id) => !elimIds.includes(id));
      return { ...prev, [rankingType]: { ...prev[rankingType], [episode.id]: seedOrder } };
    });
  };

  const reorderActiveEpisode = (episodeId: string, newOrder: string[]) => {
    setActiveOrdersByType((prev) => ({
      ...prev,
      [rankingType]: { ...prev[rankingType], [episodeId]: newOrder },
    }));
  };

  // A contestant added to the season after a given episode already happened
  // (e.g. a cast newcomer added mid-season) shouldn't retroactively appear in
  // that episode's past-rankings column — they weren't rankable yet. Compares
  // the contestant's creation date to the episode's air date (or, for DAILY
  // shows, calendar day) rather than assuming every roster member was always
  // there.
  const wasContestantOnRosterFor = (contestant: Contestant, episode: Episode) => {
    if (!contestant.createdAt) return true;
    const createdAtMs = new Date(contestant.createdAt).getTime();
    if (Number.isNaN(createdAtMs)) return true;
    if (currShow?.rankingMode === "DAILY") {
      if (!episode.dayKey) return true;
      return getTodayDayKey(createdAtMs) <= episode.dayKey;
    }
    if (!episode.airDate) return true;
    return createdAtMs <= new Date(episode.airDate).getTime();
  };

  const pastRankingsElements = (ranking: Ranking, episode: Episode) => {
    const episodeNumber = episode.episodeNumber;
    const seasonContestantIds = currSeason?.contestants?.map((contestant) => contestant.id) ?? [];
    const eligibleContestantIds = (currSeason?.contestants ?? [])
      .filter((contestant) => wasContestantOnRosterFor(contestant, episode))
      .map((contestant) => contestant.id);
    const columnEntries = buildPastRankingColumn(ranking, episodeNumber, currentSeasonEliminations, seasonContestantIds, eligibleContestantIds, getContestantName);
    const heading = formatEpisodeHeading(episodeNumber);

    // Admin edit: the column becomes draggable, starting from what it shows
    // (so a Favorite column already includes whoever went home that episode).
    // Greyed-out contestants stay locked at the bottom, and blank padding
    // cells keep the column the same height as the others.
    const rankedIds = columnEntries
      .filter((entry) => entry.contestantId && !entry.eliminated && entry.placement == null)
      .map((entry) => entry.contestantId as string);
    const lockedIds = columnEntries
      .filter((entry) => entry.contestantId && entry.eliminated)
      .map((entry) => entry.contestantId as string);
    if (editingRanking?.id === ranking.id) {
      return [
        <EpisodeComponent
          key={`${ranking.id}-editing`}
          currEpisode={episode}
          isActive
          activeContestants={editingRanking.order}
          eliminatedContestants={lockedIds}
          onReorder={(order) => setEditingRanking({ ...editingRanking, order })}
          onActivate={() => {}}
          contestants={currSeason?.contestants ?? []}
          season={currSeason}
          show={currShow}
        />,
        ...Array.from({ length: Math.max(0, columnEntries.length - editingRanking.order.length - lockedIds.length) }, (_, index) => (
          <div key={`${ranking.id}-editing-blank-${index}`} className="cell" />
        )),
      ];
    }
    // A finale column holds placements, not a ranking, so it isn't editable.
    const canEdit = isAdmin && !editingRanking && !columnEntries.some((entry) => entry.placement != null);
    // Raw grid items, not wrapped in a single spanning container — matching
    // InsightsRankingTable's proven pattern. buildPastRankingColumn now pads
    // every column to exactly the season's contestant count, so each column
    // always contributes the same number of grid cells and there's nothing
    // for grid-auto-flow: column to drift on.
    return [
      canEdit ? (
        <button
          type="button"
          className="episode-heading episode-heading-edit"
          key={`${ranking.id}-heading`}
          title={`Edit this ${rankingType === "FAVORITE" ? "Favorite" : "Winner"} ranking`}
          aria-label={`Edit ${rankingType === "FAVORITE" ? "Favorite" : "Winner"} ranking for ${currShow?.rankingMode === "DAILY" ? "day" : "episode"} ${heading}`}
          onClick={() => {
            updateRankingMutation.reset();
            setEditingRanking({ id: ranking.id, episodeNumber, order: rankedIds });
          }}
        >{heading}</button>
      ) : (
        <div className="episode-heading" key={`${ranking.id}-heading`}>{heading}</div>
      ),
      ...columnEntries.map((entry, index) => (
        <div key={`${ranking.id}-${entry.contestantId ?? `blank-${index}`}`} className={`cell${entry.eliminated ? ' eliminated-episode' : ''}`}>
          {entry.contestantId && (
            <ContestantIcon
              name={getContestantName(entry.contestantId)}
              photoUrl={getContestantPhotoUrl(entry.contestantId)}
              id={entry.contestantId}
              isActive={false}
              isEliminated={entry.eliminated}
              dimmed={selectedContestantId != null && entry.contestantId !== selectedContestantId}
              placement={entry.placement}
              season={currSeason}
              show={currShow}
              episodeNumber={episodeNumber}
            />
          )}
        </div>
      )),
    ];
  };

  // Renders a locked column for an episode nobody could (or, for a missed
  // DAILY day, no longer can) submit a real ranking for — either
  // Episode.isBackfilled (auto-created after the fact to fill a hole in the
  // timeline) or, for DAILY shows, an earlier day the current user never
  // ranked once a newer day has already opened (see the isMissedDailyDay
  // check at the call site — only the single most-recently-opened day stays
  // first-submittable). There's no real Ranking to build from in either
  // case, so this carries forward whichever order the last real submission
  // left off at (same source getLastRankingNames uses to seed a
  // freshly-activated episode) via a synthetic Ranking fed into
  // buildPastRankingColumn, so the locked column stays visually continuous
  // across the gap instead of jumping to an unrelated order. Eliminated
  // contestants render with the same grayscale as every other column
  // (isEliminated) so that real distinction isn't lost; everyone else in the
  // column renders dimmed (not fully grayed) to signal "not actually
  // submitted" without being indistinguishable from an eliminated cell.
  const lockedEpisodeElements = (episode: Episode) => {
    const episodeNumber = episode.episodeNumber;
    const seasonContestantIds = currSeason?.contestants?.map((contestant) => contestant.id) ?? [];
    const eligibleContestantIds = (currSeason?.contestants ?? [])
      .filter((contestant) => wasContestantOnRosterFor(contestant, episode))
      .map((contestant) => contestant.id);
    const carriedOrder = getLastRankingNames(episodeNumber);
    const syntheticRanking: Ranking = { id: `locked-${episode.id}`, userId: "", episodeId: episode.id, type: rankingType, contestantIds: carriedOrder };
    const columnEntries = buildPastRankingColumn(syntheticRanking, episodeNumber, currentSeasonEliminations, seasonContestantIds, eligibleContestantIds, getContestantName);
    const heading = formatEpisodeHeading(episodeNumber);
    const awaitingResults = finalePending && episode.id === finaleEpisodeId;
    return [
      <div className="episode-heading" key={`${episode.id}-heading`}>{heading}</div>,
      ...columnEntries.map((entry, index) => (
        <div key={`${episode.id}-${entry.contestantId ?? `blank-${index}`}`} className={`cell locked-episode${entry.eliminated ? ' eliminated-episode' : ''}`}>
          {entry.contestantId && (
            <ContestantIcon
              name={getContestantName(entry.contestantId)}
              photoUrl={getContestantPhotoUrl(entry.contestantId)}
              id={entry.contestantId}
              isActive={false}
              isEliminated={entry.eliminated}
              // A finalist's placement is a real result, unlike the carried-over
              // order around it, so it isn't dimmed; nor is a finalist still
              // waiting on the finale's result.
              dimmed={!entry.placement && !(awaitingResults && !entry.eliminated)}
              placement={entry.placement}
              placementPending={awaitingResults && !entry.eliminated}
              season={currSeason}
              show={currShow}
              episodeNumber={episodeNumber}
            />
          )}
        </div>
      )),
    ];
  };

  const rankTypeTabs = <div className="rank-tabs">
    <div
      className={`rank-tab${rankingType == "FAVORITE" ? ' rank-tab-active' : ""}`}
      onClick={()=>setRankingType("FAVORITE")}
      data-tooltip-id="rank-type-tooltip"
      data-tooltip-content="Order the contestants from favorite to least favorite"
    >Favorite</div>
    <div
      className={`rank-tab${rankingType == "WINNER" ? ' rank-tab-active' : ""}`}
      onClick={()=>setRankingType("WINNER")}
      data-tooltip-id="rank-type-tooltip"
      data-tooltip-content="Order the contestants based on who you think will win the competition"
    >Winner</div>
    <Tooltip id="rank-type-tooltip" positionStrategy="fixed" style={{ maxWidth: "14rem" }} />
  </div>

  // DAILY-mode only: once a newer day has opened, an earlier day the current
  // user never submitted a ranking for is no longer first-submittable — only
  // the single most-recently-opened rankable day stays open for that. Not
  // applied to EPISODE-mode shows, which keep every open episode
  // first-submittable indefinitely (unchanged, deliberate existing design).
  const latestRankableEpisodeId = rankableEpisodes[rankableEpisodes.length - 1]?.id;

  // Once the user has submitted this tab's ranking type for an episode, every
  // earlier episode they never ranked (with that type) is locked, so nobody
  // can go back and fill in an old episode with hindsight. The server rejects
  // those submissions too (hasLaterRanking in backend/src/routes/rankings.ts).
  const latestSubmittedEpisodeNumber = Math.max(-Infinity, ...pastRankingForType.map((r) => r.episode?.episodeNumber ?? -Infinity));

  const rankingGrid = <div className="ranking-grid-wrapper">
    {/* Overlaid on top of the scrolling grid (not part of its scroll
        content), so it's trivially centered within whatever's currently
        visible — no need to track scroll position at all. */}
    <div className="episode-title-overlay">{currShow?.rankingMode === "DAILY" ? "Day" : "Episode"}</div>
    <div className="ranking-grid" ref={gridRef} style={{gridTemplateColumns: `repeat(${rankableEpisodes.length + 1}, 2.5rem) 1fr`, gridTemplateRows: `1fr 1.25rem repeat(${currSeason?.contestants?.length}, 1fr)`}}>
    <div className="grid-heading rank-column-cell">Rank</div>
    <div className="episode-heading rank-column-cell rank-spacer"></div>
    {currSeason?.contestants?.map((contestant, index) => {
      return (
        <div key={`rank-${index+1}`} className="grid-item rank-column-cell">
          {index + 1}
        </div>
      );
    })}
    <div className="grid-heading" style={{ gridColumn: `span ${rankableEpisodes.length + 1}` }}></div>
      {rankableEpisodes.map((episode) => {
        const inPastRankings = checkPastRankings(episode.id);
        if (inPastRankings) return pastRankingsElements(inPastRankings, episode);
        const isMissedDailyDay = currShow?.rankingMode === "DAILY" && episode.id !== latestRankableEpisodeId;
        // Once the season's admin-set endDate passes, every not-yet-submitted
        // episode locks the same way a missed daily day does (the server also
        // rejects any submission for an ended season with 403).
        // A pre-season ranking can only be submitted until the first episode airs.
        const preSeasonLocked = !!episode.isPreSeason && !isPreSeasonOpen(currSeason);
        const skippedPast = episode.episodeNumber < latestSubmittedEpisodeNumber;
        if (episode.isBackfilled || isMissedDailyDay || preSeasonLocked || skippedPast || seasonEnded) return lockedEpisodeElements(episode);
        const isActive = activeEpisodes.has(episode.id);
        const eliminatedIds = getEpisodeEliminatedIds(episode);
        return <EpisodeComponent
              currEpisode={episode}
              key={`episode-${episode.episodeNumber}`}
              isActive={isActive}
              activeContestants={activeOrdersByType[rankingType][episode.id] ?? getLastRankingNames(episode.episodeNumber).filter((id) => !eliminatedIds.includes(id))}
              eliminatedContestants={eliminatedIds}
              onReorder={(newOrder) => reorderActiveEpisode(episode.id, newOrder)}
              onActivate={() => activateEpisode(episode)}
              contestants={currSeason?.contestants}
              season={currSeason}
              show={currShow}/>;
      })}
    </div>
  </div>

  const rowCount = currSeason?.contestants?.length ?? 0;
  const episodeCount = rankableEpisodes.length;

  const rankingContainer = <div className="ranking-container">
      <div className="ranking-panel">
        {rankTypeTabs}
        {editingRanking && (
          <div className="ranking-edit-bar" role="status">
            <span>
              Editing your {rankingType === "FAVORITE" ? "Favorite" : "Winner"} ranking for{" "}
              {formatEpisodeHeading(editingRanking.episodeNumber) === "Pre"
                ? "pre-season"
                : `${currShow?.rankingMode === "DAILY" ? "Day" : "Episode"} ${editingRanking.episodeNumber}`}
            </span>
            {updateRankingMutation.isError && <span className="ranking-edit-error">Couldn't save. Try again.</span>}
            <div className="ranking-edit-actions">
              <AdminUI.SecondaryButton onClick={() => setEditingRanking(null)} disabled={updateRankingMutation.isPending}>Cancel</AdminUI.SecondaryButton>
              <AdminUI.PrimaryButton
                size="sm"
                disabled={updateRankingMutation.isPending}
                onClick={() => updateRankingMutation.mutate({ id: editingRanking.id, contestantIds: editingRanking.order })}
              >{updateRankingMutation.isPending ? "Saving..." : "Save"}</AdminUI.PrimaryButton>
            </div>
          </div>
        )}
        {rowCount === 0
          ? <p className="ranking-placeholder">No contestants have been added to this season yet.</p>
          : episodeCount === 0
            ? <p className="ranking-placeholder">{
                noPreSeasonWinner && isPreSeasonVisible(currSeason)
                  ? "Winner rankings open once the season starts and the Traitors are revealed."
                  : currShow?.rankingMode === "DAILY" ? "Ranking opens once the season premieres." : "No episodes have been added to this season yet."
              }</p>
            : rankingGrid}
      </div>
      <div className="active-episodes-container">
          {[...activeEpisodes].map((episodeId) => {
            const episode = rankableEpisodes.find(e => e.id === episodeId);
            const label = episode?.isPreSeason ? "Pre-season" : `${currShow?.rankingMode === "DAILY" ? "Day" : "Episode"} ${episode?.episodeNumber ?? ""}`;
            return <div className="remove-button px-2 text-xs" key={episodeId} onClick={()=>removeActiveEpisode(episodeId)}>X {label}</div>;
          })}
        </div>
      </div>

  const topBar = <div className="ranking-top-bar">
    <div className="ranking-top-bar-left">
      <ShowSelect
          shows={shows}
          currShowId={showId}
          onSelectShow={(id) => {
            const show = shows.find(s => s.id === id);
            if (show) navigate(`/ranking/${slugifyShowName(show.name)}`);
          }}
        />
      {currShow && (
        <h1 className="font-bold rank-type-heading">
          Current Season: <span className="rank-type-heading-number">{currSeason?.seasonNumber}</span>
        </h1>
      )}
      {currShow && (
        <ContestantSelect
          contestants={currSeason?.contestants ?? []}
          show={currShow}
          selectedContestantId={selectedContestantId}
          onChange={setSelectedContestantId}
        />
      )}
      {currShow && (
      <div className={`button${checkSubmitDisabled() ? '-inactive' : ''} px-4 my-auto min-w-40 mx-auto`} onClick={() => !checkSubmitDisabled() && setSubmitModalDisplayFlag(true)}>
            Submit Rankings
          </div>
    )}
    </div>
    
  </div>

  return (
    <div className="rankings-page">
      <h1 className="font-bold text-gray-800 page-header">Ranking Page</h1>

      <div className="rankings-content">
        {topBar}
        {!showId ? (
          <p className="ranking-placeholder">Please select a show.</p>
        ) : (
          <>
            {/* Fed the full, unfiltered episode list (not rankableEpisodes) —
                it needs to see not-yet-rankable episodes to find "next up". */}
            <RankingCountdown episodes={currSeason?.episodes ?? []} rankingMode={currShow?.rankingMode} premiereDate={currSeason?.premiereDate} startDate={currSeason?.startDate} endDate={currSeason?.endDate} resultsPending={finalePending} />
            <main className="rankings-main">
              {user && rankingContainer}
            </main>
          </>
        )}
      </div>
      {submitModalDisplayFlag && <SubmitRankingsModal displayFlag={submitModalDisplayFlag} setDisplayFlag={setSubmitModalDisplayFlag} handleSubmit={handleSubmit}/>}
    </div>
  );
};

export default RankingComponent2;
