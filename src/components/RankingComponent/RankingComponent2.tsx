import { AccountTypes, ShowFormats, type Contestant, type Episode, type Ranking, type RankType, type Team } from "../../utils/Constants";
import { startTransition, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useSelector } from "react-redux";
import { buildPastRankingColumn, getContestantPhotoUrl as contestantPhotoSrc, getEliminatedThrough, getEliminationOrder, getWinnerGroupTeam, getWinnerTeamGroups, splitByWinnerTeam, submitRankings, updateRanking } from "../../utils/util";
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
import { isRankableNow, getTodayDayKey, isSeasonEnded, isPreSeasonVisible, isPreSeasonOpen, formatEpisodeHeading, getFinaleEpisode, isFinaleResultsPending, getCurrentSeason, getRankingEditDeadlineMs, isRankingEditOpen } from "../../utils/episodeRankability";
import RankingCountdown from "../RankingCountdown/RankingCountdown";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEliminations, useShows, useShowTree, useUserRankings, userRankingsQueryKey } from "../../hooks/queries";
import { slugifyShowName } from "../../utils/slug";
import PageLoading from "../PageLoading/PageLoading";
import TraitorsWinnerHelp from "../TraitorsWinnerHelp/TraitorsWinnerHelp";
import { useMediaQuery } from "../../hooks/useMediaQuery";
import { useImagesPreloaded } from "../../hooks/useImagesPreloaded";

const emptyActiveEpisodesByType = (): Record<RankType, Set<string>> => ({
  FAVORITE: new Set<string>(),
  WINNER: new Set<string>(),
});

const emptyActiveOrdersByType = (): Record<RankType, Record<string, string[]>> => ({
  FAVORITE: {},
  WINNER: {},
});

const TEAMS: Team[] = ["FAITHFUL", "TRAITOR"];
// The Traitors' Winner tab: one card per team, Traitors first.
const TEAM_CARDS: Team[] = ["TRAITOR", "FAITHFUL"];

// A draft of the user's own edit for one ranking type: the submitted
// ranking, what its column showed (seed / seedTeam) and the edited values.
type OwnEditDraft = { ranking: Ranking; seed: string[]; order: string[]; seedTeam: Team | null; winningTeam: Team | null };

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
  // (Anyone's own latest ranking is edited differently: see startOwnEdit.)
  const [editingRanking, setEditingRanking] = useState<{ id: string; episodeNumber: number; order: string[]; winningTeam: Team | null } | null>(null);
  // The user's own edit of their latest Favorite/Winner rankings (open until
  // the next episode airs): one draft per submitted type, kept across tab
  // switches and saved together from the countdown bar (only changed types
  // are sent). See startOwnEdit.
  const [ownEdit, setOwnEdit] = useState<{ episode: Episode; byType: Partial<Record<RankType, OwnEditDraft>> } | null>(null);
  // The Traitors: the team picked to win in each active Winner column, by
  // episode id. Only set for columns split into two teams.
  const [winningTeamByEpisode, setWinningTeamByEpisode] = useState<Record<string, Team>>({});
  // The Traitors' Winner cards: which team cards each active episode has been
  // opened in. Opening one card doesn't open the other; an unopened card's
  // players are submitted in their carried-over order.
  const [activeCardsByEpisode, setActiveCardsByEpisode] = useState<Record<string, Team[]>>({});

  // Scrolled to the far right on load/whenever the episode columns change,
  // so an overflowing grid (see .ranking-grid's overflow-x:auto, RankingComponent.css)
  // defaults to showing the most recent episode instead of episode 1.
  // (Every grid in the panel: the Traitors' Winner tab has one per team card.)
  const panelRef = useRef<HTMLDivElement>(null);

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

  // The contestant photos are fetched before the table shows, so it appears
  // with every icon in place instead of dozens popping in one by one. Only
  // the table waits: the top bar and countdown show as soon as the data is
  // in, with the same loading circle where the table will be.
  const photosReady = useImagesPreloaded(
    currSeason?.contestants?.map((c) => contestantPhotoSrc(c.name, c.photoUrl, currSeason, currShow)) ?? [],
  );

  // Which show the table is currently built for. On a show change the top
  // bar and countdown switch at once while the table area shows the loading
  // circle; the new table is then built in a transition, which React does in
  // small chunks, so the circle can paint and keep spinning instead of the
  // page freezing (Big Brother's ~1,450 icons took the better part of a
  // second on a slow CPU). The effects that reload the show's rankings run
  // as ordinary updates first, so the table is built once, with final data.
  const [tableShowId, setTableShowId] = useState(showId);
  const tableReady = tableShowId === showId;
  // Only a real switch fades the circle in (see .ranking-table-switching),
  // so a quick one between small shows doesn't pop it in and out.
  const tableSwitching = !tableReady && tableShowId !== undefined;
  useEffect(() => {
    if (tableShowId !== showId) startTransition(() => setTableShowId(showId));
  }, [showId, tableShowId]);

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
      : isRankableNow(episode, currShow?.rankingMode ?? "EPISODE", currShow) || (finalePending && episode.id === finaleEpisodeId))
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

  // Saves the user's own edit: resubmits only the changed types, which the
  // server treats as replacing the existing rankings (createMany).
  const saveOwnEditMutation = useMutation({
    mutationFn: submitRankings,
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: userRankingsQueryKey(user?.id) }),
        queryClient.invalidateQueries({ queryKey: ["rankingsInsights"] }),
      ]);
      setOwnEdit(null);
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
    setWinningTeamByEpisode({});
    setActiveCardsByEpisode({});
    setEditingRanking(null);
    setOwnEdit(null);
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
  // A layout effect, so it scrolls before the browser paints: the table is
  // built in a transition (see tableShowId), whose commit gets painted
  // before ordinary effects run, which showed the first ~20 days for a
  // frame before jumping to the latest.
  useLayoutEffect(() => {
    if (loadingFlag || !photosReady || !tableReady) return;
    panelRef.current?.querySelectorAll<HTMLElement>(".ranking-grid").forEach((grid) => {
      grid.scrollLeft = grid.scrollWidth;
    });
  }, [loadingFlag, photosReady, tableReady, currSeason?.id, rankableEpisodes.length, currSeason?.contestants?.length, rankingType]);

  // The Traitors' Winner ranking: each team is ranked in its own card,
  // numbered from 1, plus a pick of which team wins; the server stacks the
  // two orders (winner first) into the saved ranking. getTeamGroups is null
  // for a column with no team pick (other shows, Favorite, pre-season, or
  // only one team still has players, e.g. before any Traitor is marked).
  const isTraitorsShow = currShow?.format === ShowFormats.TRAITORS;
  const teamCards = isTraitorsShow && rankingType === "WINNER";
  const getTeamGroups = (type: RankType, ids: string[], episode: Pick<Episode, "episodeNumber" | "isPreSeason">) =>
    isTraitorsShow && type === "WINNER" && !episode.isPreSeason && currSeason
      ? getWinnerTeamGroups(ids, episode.episodeNumber, currSeason)
      : null;

  // Desktop stacks the tabs in the sidebar, where a tooltip above "Winner"
  // would cover "Favorite"; it opens into the empty space to their left
  // instead (flipping right if there's no room). On mobile the tabs are a row
  // above the table, so it opens above them.
  // (Above the early return below, like every hook here.)
  const tabsStacked = useMediaQuery("(min-width: 801px)");

  // A user's latest submitted Favorite and Winner rankings stay editable until
  // the next episode airs (isRankingEditOpen, same rule as the server's
  // replace-on-resubmit in POST /api/rankings/createMany). That makes them all
  // the same episode (the latest aired one), so one Edit re-opens every type
  // at once (startOwnEdit). editClock only forces a re-render at the
  // deadline, so the countdown bar's Edit button disappears when the episode
  // airs.
  const [editClock, setEditClock] = useState(() => Date.now());
  const latestOwnRankingOf = (rankings: Ranking[]) => rankings.reduce<{ ranking: Ranking; episode: Episode } | null>((latest, ranking) => {
    const episode = currSeason?.episodes?.find((e) => e.id === ranking.episodeId);
    return episode && (!latest || episode.episodeNumber > latest.episode.episodeNumber) ? { ranking, episode } : latest;
  }, null);
  const latestOwnRankings = [latestOwnRankingOf(favoriteRankings), latestOwnRankingOf(winnerRankings)]
    .filter((entry): entry is { ranking: Ranking; episode: Episode } => entry != null);
  const ownEditDeadline = latestOwnRankings.reduce<number | null>((soonest, { episode }) => {
    const deadline = getRankingEditDeadlineMs(episode, currSeason);
    return deadline != null && (soonest == null || deadline < soonest) ? deadline : soonest;
  }, null);
  useEffect(() => {
    if (ownEditDeadline == null) return;
    const wait = ownEditDeadline - Date.now();
    if (wait <= 0) return;
    // setTimeout overflows past ~24.8 days; re-check then instead.
    const timer = setTimeout(() => setEditClock(Date.now()), Math.min(wait + 50, 2 ** 31 - 1));
    return () => clearTimeout(timer);
  }, [ownEditDeadline, editClock]);
  const ownEditables = latestOwnRankings.filter(({ episode }) => isRankingEditOpen(episode, currSeason, Date.now()));
  const ownEditEpisode = ownEditables[0]?.episode ?? null;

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
    if (rankingType === "WINNER") {
      setActiveCardsByEpisode((prev) => {
        const rest = { ...prev };
        delete rest[episodeId];
        return rest;
      });
      setWinningTeamByEpisode((prev) => {
        const rest = { ...prev };
        delete rest[episodeId];
        return rest;
      });
    }
  };

  // The active Winner columns that are split into teams, with their episode
  // and current (unstacked) order.
  const splitWinnerColumns = () =>
    Array.from(activeEpisodesByType.WINNER).flatMap((episodeId) => {
      const episode = rankableEpisodes.find((e) => e.id === episodeId);
      const order = activeOrdersByType.WINNER[episodeId];
      const groups = episode && order ? getTeamGroups("WINNER", order, episode) : null;
      return episode && groups ? [{ episode, groups }] : [];
    });
  const missingTeamPicks = splitWinnerColumns().filter(({ episode }) => !winningTeamByEpisode[episode.id]);

  const handleSubmit = async () => {
    // Submits active episodes for both Favorite and Winner, not just the
    // currently viewed rankingType — the submit action isn't scoped to the
    // tab in view.
    const rankingsList = (Object.keys(activeEpisodesByType) as RankType[]).flatMap((type) =>
      Array.from(activeEpisodesByType[type]).map((episodeId) => {
        const order = activeOrdersByType[type][episodeId] ?? [];
        const episode = rankableEpisodes.find((e) => e.id === episodeId);
        const groups = episode ? getTeamGroups(type, order, episode) : null;
        const winningTeam = groups ? winningTeamByEpisode[episodeId] : undefined;
        // A Traitors Winner column is sent as one order per team card; the
        // server stacks them.
        const byTeam = isTraitorsShow && type === "WINNER" && episode && !episode.isPreSeason && currSeason;
        return {
          userId: user.id,
          episodeId,
          ...(byTeam ? { teamOrders: splitByWinnerTeam(order, episode.episodeNumber, currSeason) } : { rankings: order }),
          type,
          ...(winningTeam ? { winningTeam } : {}),
        };
      })
    );
    await submitRankingsMutation.mutateAsync(rankingsList);
    setActiveEpisodesByType(emptyActiveEpisodesByType());
    setActiveOrdersByType(emptyActiveOrdersByType());
    setWinningTeamByEpisode({});
    setActiveCardsByEpisode({});
  };

  const checkPastRankings = (episodeId) => {
    const hit = pastRankingForType.find((r) => r.episodeId === episodeId);
    return hit ?? null;
  }

  const checkSubmitDisabled = () => {
    // An episode activated before the season's end can't be submitted once
    // it has passed.
    if (seasonEnded) return true;
    // Every split Traitors Winner column needs a winning team.
    if (missingTeamPicks.length > 0) return true;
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

  const activateEpisode = (episode: Episode, team?: Team) => {
    if (team) {
      setActiveCardsByEpisode((prev) =>
        prev[episode.id]?.includes(team) ? prev : { ...prev, [episode.id]: [...(prev[episode.id] ?? []), team] });
    }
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
    // The Traitors' "who will win" pick starts empty every episode (not carried
    // over from the last Winner ranking), so it's a fresh choice each week.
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
  const createdDayKeys = new Map<string, string>();
  const wasContestantOnRosterFor = (contestant: Contestant, episode: Episode) => {
    if (!contestant.createdAt) return true;
    const createdAtMs = new Date(contestant.createdAt).getTime();
    if (Number.isNaN(createdAtMs)) return true;
    if (currShow?.rankingMode === "DAILY") {
      if (!episode.dayKey) return true;
      // Cached per contestant: the Intl date formatting is slow enough to
      // matter when it runs for every cell of Big Brother's 85-day table.
      let createdDayKey = createdDayKeys.get(contestant.createdAt);
      if (createdDayKey === undefined) {
        createdDayKey = getTodayDayKey(createdAtMs);
        createdDayKeys.set(contestant.createdAt, createdDayKey);
      }
      return createdDayKey <= episode.dayKey;
    }
    if (!episode.airDate) return true;
    return createdAtMs <= new Date(episode.airDate).getTime();
  };

  // The Traitors' Winner cards: which card a player is in as of an episode
  // (no team set counts as Faithful), and filler cells so every column of a
  // card has the card's row count.
  const teamOfId = (id: string, episodeNumber: number): Team => {
    const contestant = currSeason?.contestants?.find((c) => c.id === id);
    return contestant && currSeason ? getWinnerGroupTeam(contestant, episodeNumber, currSeason) : "FAITHFUL";
  };
  const onTeam = (team: Team | undefined, episodeNumber: number) => (id: string) => !team || teamOfId(id, episodeNumber) === team;
  // `bordered`: padding below an active column, continuing its border (the
  // last one draws the bottom edge; see EpisodeComponent's paddedBelow).
  const blankCells = (count: number, key: string, bordered = false) =>
    Array.from({ length: Math.max(0, count) }, (_, index) => (
      <div
        key={`${key}-${index}`}
        className={`cell${bordered ? ` column-border${index === count - 1 ? " column-border-bottom" : ""}` : ""}`}
      />
    ));
  // A card's new order, put back into the column's whole order.
  const mergeTeamOrder = (full: string[], team: Team, teamOrder: string[], episodeNumber: number) =>
    [...teamOrder, ...full.filter((id) => teamOfId(id, episodeNumber) !== team)];
  const winnerHeadingClass = (team: Team | undefined, picked: Team | null | undefined) =>
    team && picked === team ? "episode-heading-winner" : undefined;

  // What an edit starts from: the column's ranked (not greyed, not placed)
  // contestants in the order it shows.
  const getEditSeed = (columnEntries: ReturnType<typeof buildPastRankingColumn>) => columnEntries
    .filter((entry) => entry.contestantId && !entry.eliminated && entry.placement == null)
    .map((entry) => entry.contestantId as string);
  const startEditing = (ranking: Ranking, episode: Episode) => {
    const seasonContestantIds = currSeason?.contestants?.map((contestant) => contestant.id) ?? [];
    const eligibleContestantIds = (currSeason?.contestants ?? [])
      .filter((contestant) => wasContestantOnRosterFor(contestant, episode))
      .map((contestant) => contestant.id);
    const columnEntries = buildPastRankingColumn(ranking, episode.episodeNumber, currentSeasonEliminations, seasonContestantIds, eligibleContestantIds, getContestantName);
    updateRankingMutation.reset();
    setEditingRanking({ id: ranking.id, episodeNumber: episode.episodeNumber, order: getEditSeed(columnEntries), winningTeam: ranking.winningTeam ?? null });
  };

  // Opens edit mode on the user's latest Favorite and Winner rankings (still
  // editable until the next episode airs): one draft per submitted type,
  // seeded with what its column shows. The columns stay past columns (no
  // "⊗ Episode N" chip, nothing for Submit Rankings), drawn draggable with a
  // border by pastRankingsElements, and the countdown bar becomes a Save bar.
  const startOwnEdit = () => {
    const episode = ownEditables[0]?.episode;
    if (!episode) return;
    const byType: Partial<Record<RankType, OwnEditDraft>> = {};
    for (const { ranking } of ownEditables) {
      const seasonContestantIds = currSeason?.contestants?.map((contestant) => contestant.id) ?? [];
      const eligibleContestantIds = (currSeason?.contestants ?? [])
        .filter((contestant) => wasContestantOnRosterFor(contestant, episode))
        .map((contestant) => contestant.id);
      const seed = getEditSeed(buildPastRankingColumn(ranking, episode.episodeNumber, currentSeasonEliminations, seasonContestantIds, eligibleContestantIds, getContestantName));
      const team = ranking.winningTeam ?? null;
      byType[ranking.type as RankType] = { ranking, seed, order: seed, seedTeam: team, winningTeam: team };
    }
    saveOwnEditMutation.reset();
    setOwnEdit({ episode, byType });
  };
  const updateOwnDraft = (type: RankType, change: Partial<OwnEditDraft>) =>
    setOwnEdit((prev) => prev?.byType[type] ? { ...prev, byType: { ...prev.byType, [type]: { ...prev.byType[type]!, ...change } } } : prev);

  // `team`/`rows`: render only that team's players, padded to the card's rows.
  const pastRankingsElements = (ranking: Ranking, episode: Episode, team?: Team, rows?: number) => {
    const episodeNumber = episode.episodeNumber;
    const seasonContestantIds = currSeason?.contestants?.map((contestant) => contestant.id) ?? [];
    const eligibleContestantIds = (currSeason?.contestants ?? [])
      .filter((contestant) => wasContestantOnRosterFor(contestant, episode))
      .map((contestant) => contestant.id);
    const columnEntries = buildPastRankingColumn(ranking, episodeNumber, currentSeasonEliminations, seasonContestantIds, eligibleContestantIds, getContestantName);
    const heading = formatEpisodeHeading(episodeNumber);
    const inTeam = onTeam(team, episodeNumber);
    const shownEntries = team ? columnEntries.filter((entry) => entry.contestantId && inTeam(entry.contestantId)) : columnEntries;
    const cellCount = rows ?? columnEntries.length;

    // Admin edit: the column becomes draggable, starting from what it shows
    // (so a Favorite column already includes whoever went home that episode).
    // Greyed-out contestants stay locked at the bottom, and blank padding
    // cells keep the column the same height as the others.
    const lockedIds = columnEntries
      .filter((entry) => entry.contestantId && entry.eliminated)
      .map((entry) => entry.contestantId as string);
    // The same draggable column serves an admin's edit (editingRanking) and
    // the user's own edit (ownEdit).
    const ownDraft = ownEdit?.byType[ranking.type as RankType];
    const draft = editingRanking?.id === ranking.id ? editingRanking : ownDraft?.ranking.id === ranking.id ? ownDraft : null;
    if (draft) {
      const isOwn = draft === ownDraft;
      const editOrder = draft.order.filter(inTeam);
      const editLocked = lockedIds.filter(inTeam);
      const setOrder = (order: string[]) => {
        const full = team ? mergeTeamOrder(draft.order, team, order, episodeNumber) : order;
        if (isOwn) updateOwnDraft(ranking.type as RankType, { order: full });
        else if (editingRanking) setEditingRanking({ ...editingRanking, order: full });
      };
      const blankCount = cellCount - editOrder.length - editLocked.length;
      return [
        <EpisodeComponent
          key={`${ranking.id}-editing`}
          currEpisode={episode}
          isActive
          activeContestants={editOrder}
          eliminatedContestants={editLocked}
          onReorder={setOrder}
          onActivate={() => {}}
          contestants={currSeason?.contestants ?? []}
          season={currSeason}
          show={currShow}
          headingClassName={winnerHeadingClass(team, draft.winningTeam)}
          paddedBelow={blankCount > 0}
        />,
        ...blankCells(blankCount, `${ranking.id}-editing-blank`, true),
      ];
    }
    // A finale column holds placements, not a ranking, so it isn't editable.
    const canEdit = isAdmin && !editingRanking && !ownEdit && !columnEntries.some((entry) => entry.placement != null);
    // Raw grid items, not wrapped in a single spanning container — matching
    // InsightsRankingTable's proven pattern. buildPastRankingColumn now pads
    // every column to exactly the season's contestant count, so each column
    // always contributes the same number of grid cells and there's nothing
    // for grid-auto-flow: column to drift on.
    return [
      canEdit ? (
        <button
          type="button"
          className={`episode-heading episode-heading-edit${team && ranking.winningTeam === team ? " episode-heading-winner" : ""}`}
          key={`${ranking.id}-heading`}
          title={`Edit this ${rankingType === "FAVORITE" ? "Favorite" : "Winner"} ranking`}
          aria-label={`Edit ${rankingType === "FAVORITE" ? "Favorite" : "Winner"} ranking for ${currShow?.rankingMode === "DAILY" ? "day" : "episode"} ${heading}`}
          onClick={() => startEditing(ranking, episode)}
        >{heading}</button>
      ) : (
        <div
          className={`episode-heading${team && ranking.winningTeam === team ? " episode-heading-winner" : ""}`}
          key={`${ranking.id}-heading`}
          title={team && ranking.winningTeam === team ? "Picked to win" : undefined}
        >{heading}</div>
      ),
      ...shownEntries.map((entry, index) => (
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
      ...blankCells(cellCount - shownEntries.length, `${ranking.id}-pad`),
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
  const lockedEpisodeElements = (episode: Episode, team?: Team, rows?: number) => {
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
    const inTeam = onTeam(team, episodeNumber);
    const shownEntries = team ? columnEntries.filter((entry) => entry.contestantId && inTeam(entry.contestantId)) : columnEntries;
    return [
      <div className="episode-heading" key={`${episode.id}-heading`}>{heading}</div>,
      ...shownEntries.map((entry, index) => (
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
      ...blankCells((rows ?? columnEntries.length) - shownEntries.length, `${episode.id}-pad`),
    ];
  };

  // The Traitors: the pick of which team wins, for one split Winner column.
  const teamChoice = (label: string, value: Team | null | undefined, onChange: (team: Team) => void) => (
    <div className="team-choice" role="group" aria-label={label}>
      {TEAMS.map((team) => (
        <button
          key={team}
          type="button"
          aria-pressed={value === team}
          className={`team-choice-option team-choice-${team.toLowerCase()}${value === team ? " team-choice-selected" : ""}`}
          onClick={() => onChange(team)}
        >{team === "FAITHFUL" ? "Faithfuls" : "Traitors"}</button>
      ))}
    </div>
  );

  const columnLabel = (episode: Pick<Episode, "episodeNumber">) =>
    `${currShow?.rankingMode === "DAILY" ? "Day" : "Episode"} ${episode.episodeNumber}`;

  // Above the grid on the Favorite tab: a reminder while a Winner team pick
  // is missing, since Submit covers both tabs. (On the Winner tab the pick
  // sits with the active episodes, see seasonWinnerChoice.)
  const teamBar = (() => {
    const columns = splitWinnerColumns();
    if (columns.length === 0 || editingRanking) return null;
    if (rankingType !== "WINNER") {
      return missingTeamPicks.length > 0 ? (
        <p className="ranking-team-note">
          Pick a winning team for your Winner ranking of {missingTeamPicks.map(({ episode }) => columnLabel(episode)).join(", ")} before submitting.
        </p>
      ) : null;
    }
    return null;
  })();

  // The Traitors: under each active episode's chip on the Winner tab, the
  // pick of which team wins (split columns only).
  const splitWinnerIds = new Set(rankingType === "WINNER" ? splitWinnerColumns().map(({ episode }) => episode.id) : []);
  const seasonWinnerChoice = (episode: Episode) => (
    <div className="season-winner-choice">
      <span className="season-winner-question">Who do you think will win the season?</span>
      {teamChoice(`Winning team for ${columnLabel(episode)}`, winningTeamByEpisode[episode.id], (team) =>
        setWinningTeamByEpisode((prev) => ({ ...prev, [episode.id]: team }))
      )}
    </div>
  );

  const rankTypeTabs = <div className="rank-tabs">
    <div
      className={`rank-tab${rankingType == "FAVORITE" ? ' rank-tab-active' : ""}`}
      onClick={()=>setRankingType("FAVORITE")}
      data-tooltip-id="rank-type-tooltip"
      data-tooltip-content="Rank everyone from your favorite to your least favorite."
    >Favorite</div>
    <div
      className={`rank-tab${rankingType == "WINNER" ? ' rank-tab-active' : ""}`}
      onClick={()=>setRankingType("WINNER")}
      data-tooltip-id="rank-type-tooltip"
      data-tooltip-content="Rank everyone by how likely you think they are to win the season."
    >Winner</div>
  </div>

  // Outside .rank-tabs on purpose: that's a z-index stacking context, so a
  // tooltip inside it painted under the grid's sticky Rank column whenever it
  // flipped right over the table (e.g. Big Brother, too wide to leave room
  // on the left).
  const rankTypeTooltip = <Tooltip id="rank-type-tooltip" positionStrategy="fixed" place={tabsStacked ? "left" : "top"} delayShow={tabsStacked ? 250 : 0} style={{ maxWidth: "14rem", zIndex: 20 }} />;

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

  // One episode's column: a past ranking, a locked column, or the draggable
  // (or not yet activated) one. With `team`, only that team's card.
  const episodeColumn = (episode: Episode, team?: Team, rows?: number) => {
    const inPastRankings = checkPastRankings(episode.id);
    if (inPastRankings) return pastRankingsElements(inPastRankings, episode, team, rows);
    const isMissedDailyDay = currShow?.rankingMode === "DAILY" && episode.id !== latestRankableEpisodeId;
    // Once the season's admin-set endDate passes, every not-yet-submitted
    // episode locks the same way a missed daily day does (the server also
    // rejects any submission for an ended season with 403).
    // A pre-season ranking can only be submitted until the first episode airs.
    const preSeasonLocked = !!episode.isPreSeason && !isPreSeasonOpen(currSeason);
    const skippedPast = episode.episodeNumber < latestSubmittedEpisodeNumber;
    if (episode.isBackfilled || isMissedDailyDay || preSeasonLocked || skippedPast || seasonEnded) return lockedEpisodeElements(episode, team, rows);
    const isActive = activeEpisodes.has(episode.id) && (!team || !!activeCardsByEpisode[episode.id]?.includes(team));
    const inTeam = onTeam(team, episode.episodeNumber);
    const allEliminatedIds = getEpisodeEliminatedIds(episode);
    const eliminatedIds = allEliminatedIds.filter(inTeam);
    const order = activeOrdersByType[rankingType][episode.id] ?? getLastRankingNames(episode.episodeNumber).filter((id) => !allEliminatedIds.includes(id));
    const shownOrder = order.filter(inTeam);
    return [
      <EpisodeComponent
        currEpisode={episode}
        key={`episode-${episode.episodeNumber}`}
        isActive={isActive}
        activeContestants={shownOrder}
        eliminatedContestants={eliminatedIds}
        onReorder={(newOrder) => reorderActiveEpisode(episode.id, team ? mergeTeamOrder(order, team, newOrder, episode.episodeNumber) : newOrder)}
        onActivate={() => activateEpisode(episode, team)}
        contestants={currSeason?.contestants}
        season={currSeason}
        show={currShow}
        rowCount={rows}
        headingClassName={winnerHeadingClass(team, winningTeamByEpisode[episode.id])}
        paddedBelow={isActive && rows != null && rows - shownOrder.length - eliminatedIds.length > 0}
      />,
      ...(isActive && rows != null ? blankCells(rows - shownOrder.length - eliminatedIds.length, `episode-${episode.id}-pad`, true) : []),
    ];
  };

  // The ranking table: a Rank column numbered 1..rows, then one column per
  // episode. The Traitors' Winner tab has one per team card instead.
  const rankingGridFor = (rows: number, team?: Team) => <div className="ranking-grid-wrapper">
    {/* Overlaid on top of the scrolling grid (not part of its scroll
        content), so it's trivially centered within whatever's currently
        visible — no need to track scroll position at all. */}
    <div className="episode-title-overlay">{currShow?.rankingMode === "DAILY" ? "Day" : "Episode"}</div>
    <div className="ranking-grid" style={{gridTemplateColumns: `repeat(${rankableEpisodes.length + 1}, 2.5rem) 1fr`, gridTemplateRows: `1fr 1.25rem repeat(${rows}, 1fr)`}}>
    <div className="grid-heading rank-column-cell">Rank</div>
    <div className="episode-heading rank-column-cell rank-spacer"></div>
    {Array.from({ length: rows }, (_, index) => (
      <div key={`rank-${index+1}`} className="grid-item rank-column-cell">
        {index + 1}
      </div>
    ))}
    <div className="grid-heading" style={{ gridColumn: `span ${rankableEpisodes.length + 1}` }}></div>
      {rankableEpisodes.map((episode) => episodeColumn(episode, team, team ? rows : undefined))}
    </div>
  </div>;

  const renderRankingGrid = () => rankingGridFor(currSeason?.contestants?.length ?? 0);

  // The Traitors' Winner tab: a card per team, each its own table with its
  // own 1..n ranks. A card's rows are the most players it has in any column
  // (recruits move to the Traitors card from their recruitment episode).
  const teamCardRows = (team: Team) =>
    Math.max(0, ...rankableEpisodes.map((episode) =>
      (currSeason?.contestants ?? []).filter((c) => teamOfId(c.id, episode.episodeNumber) === team).length));
  const renderTeamCardsView = () => <>
  <TraitorsWinnerHelp />
  <div className="team-cards">
    {TEAM_CARDS.map((team) => {
      const rows = teamCardRows(team);
      return (
        <section key={team} className={`team-card team-card-${team.toLowerCase()}`} aria-label={team === "TRAITOR" ? "Traitors ranking" : "Faithfuls ranking"}>
          <h3 className="team-card-title">{team === "TRAITOR" ? "Traitors" : "Faithfuls"}</h3>
          {rows === 0
            ? <p className="team-card-empty">{team === "TRAITOR" ? "No Traitors have been revealed yet." : "No Faithfuls left."}</p>
            : rankingGridFor(rows, team)}
        </section>
      );
    })}
  </div>
  </>;

  // The team groups of the ranking being edited, if it's a split Traitors
  // Winner column.
  const editGroupsFor = (editing: { episodeNumber: number; order: string[] }) => {
    const episode = rankableEpisodes.find((e) => e.episodeNumber === editing.episodeNumber);
    return episode ? getTeamGroups(rankingType, editing.order, episode) : null;
  };

  const rowCount = currSeason?.contestants?.length ?? 0;
  const episodeCount = rankableEpisodes.length;

  // The table is at least as wide as the Rank column plus one column per
  // episode entered in Admin (pre-season row excluded), up to 20, so it
  // doesn't start narrow and grow every week as episodes air. Spare width
  // goes to the grid's trailing 1fr column. Never wider than the
  // row minus the 7rem sidebar and 1rem gap.
  const adminEpisodeCount = currSeason?.episodes?.filter((e) => !e.isPreSeason).length ?? 0;
  const tableMinWidth = `calc(${(Math.min(adminEpisodeCount, 20) + 1) * 2.5}rem + 2px)`;
  // On a Traitors show both tabs get the Winner tab's width (the how-to box's
  // 40rem, or the two team cards side by side if wider), so switching tabs
  // doesn't resize the table. A card is its grid (Rank + one column per
  // Winner episode, which never includes pre-season, plus the 2px grid
  // border) plus 1.2rem padding and 3px border; the cards have a 0.75rem gap.
  const winnerEpisodeCount = rankableEpisodes.filter((e) => !e.isPreSeason).length;
  const winnerSectionShown = isTraitorsShow && rowCount > 0 && winnerEpisodeCount > 0;
  const teamCardWidth = `(${(winnerEpisodeCount + 1) * 2.5 + 1.2}rem + 5px)`;
  const winnerSectionWidth = `max(40rem, 2 * ${teamCardWidth} + 0.75rem)`;
  const panelMinWidth = `min(100% - 8rem, ${winnerSectionShown ? `max(${tableMinWidth}, ${winnerSectionWidth})` : tableMinWidth})`;

  // Desktop: the tabs and the "⊗ Episode N" chips sit in a column to the left
  // of the table. On mobile the sidebar is display: contents and CSS `order`
  // puts the tabs above the table and the chips below it.
  const activeEpisodeChips = <div className="active-episodes-container">
          {[...activeEpisodes].map((episodeId) => {
            const episode = rankableEpisodes.find(e => e.id === episodeId);
            const label = episode?.isPreSeason ? "Pre-season" : `${currShow?.rankingMode === "DAILY" ? "Day" : "Episode"} ${episode?.episodeNumber ?? ""}`;
            const chip = (
              <button type="button" className="remove-button px-2 text-xs" key={episodeId} aria-label={`Remove ${label}`} onClick={()=>removeActiveEpisode(episodeId)}>
                <svg className="remove-button-icon" viewBox="0 0 16 16" aria-hidden="true">
                  <circle cx="8" cy="8" r="7" fill="none" stroke="currentColor" strokeWidth="1.4" />
                  <path d="M5.5 5.5l5 5M10.5 5.5l-5 5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
                </svg>
                {label}
              </button>
            );
            return episode && splitWinnerIds.has(episodeId) && !editingRanking
              ? <div className="active-episode-group" key={episodeId}>{chip}{seasonWinnerChoice(episode)}</div>
              : chip;
          })}
        </div>;

  // The user's own latest ranking, editable until the next episode airs.
  // Shown in the countdown bar, which already counts down to that episode.
  const unitLabel = currShow?.rankingMode === "DAILY" ? "Day" : "Episode";
  const ownEditLabel = ownEditEpisode?.isPreSeason ? "pre-season" : `${unitLabel} ${ownEditEpisode?.episodeNumber}`;
  const ownEditButton = ownEditEpisode && !ownEdit && !editingRanking ? (
    <button
      type="button"
      className="ranking-edit-own-button"
      aria-label={`Edit your rankings for ${ownEditLabel.toLowerCase()}`}
      onClick={startOwnEdit}
    >
      <svg className="ranking-edit-own-icon" viewBox="0 0 16 16" aria-hidden="true">
        <path d="M10.8 2.6l2.6 2.6-7.6 7.6-3.2.6.6-3.2z" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
        <path d="M9.4 4l2.6 2.6" stroke="currentColor" strokeWidth="1.4" />
      </svg>
      Edit {ownEditLabel} ranking
    </button>
  ) : null;

  // While editing: what's being edited, what has changed, and a Save that
  // says exactly what it will save (only changed types are sent).
  const typeName = (type: RankType) => (type === "FAVORITE" ? "Favorite" : "Winner");
  const ownEditGroups = (type: RankType, draft: OwnEditDraft) =>
    ownEdit ? getTeamGroups(type, draft.order, ownEdit.episode) : null;
  const changedTypes = ownEdit
    ? (["FAVORITE", "WINNER"] as RankType[]).filter((type) => {
        const draft = ownEdit.byType[type];
        return !!draft && (draft.order.join() !== draft.seed.join() || draft.winningTeam !== draft.seedTeam);
      })
    : [];
  const missingOwnTeamPick = !!ownEdit && changedTypes.some((type) => {
    const draft = ownEdit.byType[type]!;
    return !!ownEditGroups(type, draft) && !draft.winningTeam;
  });
  const saveOwnEdit = () => {
    if (!ownEdit || !currSeason) return;
    const { episode } = ownEdit;
    saveOwnEditMutation.mutate(changedTypes.map((type) => {
      const draft = ownEdit.byType[type]!;
      const groups = ownEditGroups(type, draft);
      const byTeam = isTraitorsShow && type === "WINNER" && !episode.isPreSeason;
      return {
        userId: user.id,
        episodeId: episode.id,
        type,
        ...(byTeam ? { teamOrders: splitByWinnerTeam(draft.order, episode.episodeNumber, currSeason) } : { rankings: draft.order }),
        ...(groups && draft.winningTeam ? { winningTeam: draft.winningTeam } : {}),
      };
    }));
  };
  const winnerDraft = ownEdit?.byType.WINNER;
  const ownEditBar = ownEdit ? (
    <div className="ranking-own-edit-bar" role="group" aria-label="Edit your ranking">
      <span className="ranking-own-edit-status">
        Editing {ownEdit.episode.isPreSeason ? "pre-season" : `${unitLabel} ${ownEdit.episode.episodeNumber}`} ·{" "}
        {changedTypes.length === 0 ? "No changes yet" : `${changedTypes.map(typeName).join(" & ")} changed`}
      </span>
      {rankingType === "WINNER" && winnerDraft && ownEditGroups("WINNER", winnerDraft) &&
        teamChoice("Winning team", winnerDraft.winningTeam, (team) => updateOwnDraft("WINNER", { winningTeam: team }))}
      {saveOwnEditMutation.isError && (
        <span className="ranking-edit-error">
          {String(saveOwnEditMutation.error?.message ?? "").includes("Editing closed")
            ? `Editing closed: the next ${unitLabel.toLowerCase()} has started.`
            : "Couldn't save. Try again."}
        </span>
      )}
      <div className="ranking-own-edit-actions">
        <AdminUI.SecondaryButton onClick={() => setOwnEdit(null)} disabled={saveOwnEditMutation.isPending}>Cancel</AdminUI.SecondaryButton>
        <AdminUI.PrimaryButton
          size="sm"
          disabled={changedTypes.length === 0 || missingOwnTeamPick || saveOwnEditMutation.isPending}
          onClick={saveOwnEdit}
        >
          {saveOwnEditMutation.isPending
            ? "Saving..."
            : changedTypes.length === 2 ? "Save both" : changedTypes.length === 1 ? `Save ${typeName(changedTypes[0])}` : "Save"}
        </AdminUI.PrimaryButton>
      </div>
    </div>
  ) : null;

  // Functions rather than ready-made elements, so a render that only shows
  // the loading circle (see tableShowId) doesn't build every icon element.
  const renderRankingContainer = () => <div className="ranking-container">
      <div className="ranking-sidebar">
        {rankTypeTabs}
        {rankTypeTooltip}
        {activeEpisodeChips}
      </div>
      <div className="ranking-panel" ref={panelRef} style={{ minWidth: panelMinWidth }}>
        {teamBar}
        {editingRanking && (
          <div className="ranking-edit-bar" role="status">
            <span>
              Editing your {rankingType === "FAVORITE" ? "Favorite" : "Winner"} ranking for{" "}
              {formatEpisodeHeading(editingRanking.episodeNumber) === "Pre"
                ? "pre-season"
                : `${currShow?.rankingMode === "DAILY" ? "Day" : "Episode"} ${editingRanking.episodeNumber}`}
            </span>
            {editGroupsFor(editingRanking) &&
              teamChoice("Winning team", editingRanking.winningTeam, (team) => setEditingRanking({ ...editingRanking, winningTeam: team }))}
            {updateRankingMutation.isError && <span className="ranking-edit-error">Couldn't save. Try again.</span>}
            <div className="ranking-edit-actions">
              <AdminUI.SecondaryButton onClick={() => setEditingRanking(null)} disabled={updateRankingMutation.isPending}>Cancel</AdminUI.SecondaryButton>
              <AdminUI.PrimaryButton
                size="sm"
                disabled={updateRankingMutation.isPending || (!!editGroupsFor(editingRanking) && !editingRanking.winningTeam)}
                onClick={() => {
                  // A Traitors Winner ranking is sent by team; the server stacks it.
                  updateRankingMutation.mutate(teamCards && currSeason
                    ? {
                        id: editingRanking.id,
                        teamOrders: splitByWinnerTeam(editingRanking.order, editingRanking.episodeNumber, currSeason),
                        ...(editGroupsFor(editingRanking) ? { winningTeam: editingRanking.winningTeam } : {}),
                      }
                    : { id: editingRanking.id, contestantIds: editingRanking.order });
                }}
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
            : teamCards ? renderTeamCardsView() : renderRankingGrid()}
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
            <RankingCountdown episodes={currSeason?.episodes ?? []} rankingMode={currShow?.rankingMode} episodeLengthMinutes={currShow?.episodeLengthMinutes} premiereDate={currSeason?.premiereDate} startDate={currSeason?.startDate} endDate={currSeason?.endDate} resultsPending={finalePending} action={user && photosReady && tableReady ? ownEditBar ?? ownEditButton : null} />
            <main className="rankings-main">
              {/* Not fullPage: mid-viewport lands on the countdown on mobile,
                  where the top bar is much taller. */}
              {user && (photosReady && tableReady
                ? renderRankingContainer()
                : <div className={tableSwitching ? "ranking-table-switching" : undefined}><PageLoading /></div>)}
            </main>
          </>
        )}
      </div>
      {submitModalDisplayFlag && <SubmitRankingsModal displayFlag={submitModalDisplayFlag} setDisplayFlag={setSubmitModalDisplayFlag} handleSubmit={handleSubmit}/>}
    </div>
  );
};

export default RankingComponent2;
