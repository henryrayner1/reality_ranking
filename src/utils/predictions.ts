import type { Contestant, Episode, EliminationEntry, PredictionInsightsEpisode, Season, Team } from "./Constants";
import { getTeamAsOf, getWinnerGroupTeam } from "./util";
import { getEpisodeEndMs, getFirstAirMs, isPreSeasonOpen, isSeasonEnded, type EpisodeLengthShow } from "./episodeRankability";

// Kept in sync by hand with backend/src/utils/predictions.ts. If the two
// drift, the page offers a prediction the server then rejects (or hides one
// it would accept).

type PredictionEpisode = Pick<Episode, "airDate" | "isPreSeason" | "isFinale" | "eliminationCount"> & { episodeNumber?: number };
type PredictionSeason = Omit<Parameters<typeof getFirstAirMs>[0], "episodes"> & {
  endDate?: string | null;
  episodes?: Pick<Episode, "airDate" | "isPreSeason" | "episodeNumber" | "lengthMinutes">[];
};

// When the episode before this one finishes airing (its air time plus its
// length), or -Infinity if there's no earlier scheduled episode. The next
// episode's prediction only opens then, so nobody predicts episode N+1 while
// episode N is still on air.
export const getPreviousEpisodeEndMs = (
  episode: PredictionEpisode,
  season: PredictionSeason,
  show?: EpisodeLengthShow
): number => {
  if (episode.episodeNumber == null) return -Infinity;
  const prev = (season.episodes ?? [])
    .filter((e) => !e.isPreSeason && !!e.airDate && e.episodeNumber < episode.episodeNumber!)
    .sort((a, b) => b.episodeNumber - a.episodeNumber)[0];
  return prev ? getEpisodeEndMs(prev, show) : -Infinity;
};

// A prediction can be made (or changed) for an episode of a "By episode"
// show from when the previous episode finishes until the moment it airs, as
// long as somebody actually leaves in it (eliminationCount > 0) or it's the
// finale, and the season hasn't ended. DAILY shows aren't supported.
export const isPredictionOpen = (
  episode: PredictionEpisode,
  season: PredictionSeason,
  rankingMode: string | undefined,
  now: number = Date.now(),
  format?: string,
  show?: EpisodeLengthShow
): boolean => {
  if (rankingMode === "DAILY") return false;
  if (episode.isPreSeason || !episode.airDate) return false;
  const airMs = new Date(episode.airDate).getTime();
  if (Number.isNaN(airMs) || now >= airMs) return false;
  if (now < getPreviousEpisodeEndMs(episode, season, show)) return false;
  if (isSeasonEnded(season, now)) return false;
  // The Traitors: nothing is predictable until the first episode has aired.
  // Before then the only prediction is the pre-season "who are the
  // Traitors?" pick, so episode 1 never gets an elimination prediction.
  if (format === "TRAITORS" && now < getFirstAirMs(season)) return false;
  return !!episode.isFinale || (episode.eliminationCount ?? 1) > 0;
};

// The Traitors: the pre-season "Who will be the Traitors?" prediction is made on
// the season's pre-season Episode row (episodeNumber 0), whose
// eliminationCount is how many Traitors to pick. It's open while pre-season
// ranking is (from the season's startDate until the first episode airs).
export const isTraitorPicksOpen = (
  episode: Pick<Episode, "isPreSeason" | "eliminationCount">,
  season: Parameters<typeof isPreSeasonOpen>[0] & { endDate?: string | null },
  show: { format?: string; rankingMode?: string } | null | undefined,
  now: number = Date.now()
): boolean =>
  show?.format === "TRAITORS" &&
  show.rankingMode !== "DAILY" &&
  !!episode.isPreSeason &&
  (episode.eliminationCount ?? 1) > 0 &&
  isPreSeasonOpen(season, now) &&
  !isSeasonEnded(season, now);

// Contestants still in the competition going into `episodeNumber`: everyone
// on the roster without an elimination on an earlier episode.
export const getRemainingContestantIds = (
  contestantIds: string[],
  eliminations: { contestantId: string; episodeNumber: number }[],
  episodeNumber: number
): string[] => {
  const gone = new Set(
    eliminations.filter((e) => e.episodeNumber < episodeNumber).map((e) => e.contestantId)
  );
  return contestantIds.filter((id) => !gone.has(id));
};

// The show tree (GET /api/shows/) embeds each episode's raw Elimination rows,
// not the grouped `Elimination` shape the Episode type claims.
export const getEpisodeEliminations = (episode: Episode): EliminationEntry[] =>
  (episode.eliminations ?? []) as unknown as EliminationEntry[];

export const getSeasonEliminations = (season: Season) =>
  (season.episodes ?? []).flatMap((ep) =>
    getEpisodeEliminations(ep).map((el) => ({ contestantId: el.contestantId, episodeNumber: ep.episodeNumber }))
  );

// Real (non-pre-season) episodes, in airing order.
export const getRealEpisodes = (season: Season): Episode[] =>
  [...(season.episodes ?? [])].filter((e) => !e.isPreSeason).sort((a, b) => a.episodeNumber - b.episodeNumber);

// The next episode users can predict, if any: the earliest still-open one.
export const getNextPredictableEpisode = (
  season: Season,
  rankingMode: string | undefined,
  now: number = Date.now(),
  format?: string,
  show?: EpisodeLengthShow
): Episode | null =>
  getRealEpisodes(season).find((e) => isPredictionOpen(e, season, rankingMode, now, format, show)) ?? null;

// While an episode is on air nothing is predictable yet: the next one opens
// once it finishes. Returns that next episode and when it opens, for the
// Predictions page's "opens in" note, or null if nothing is waiting on that.
export const getUpcomingPredictionOpening = (
  season: Season,
  rankingMode: string | undefined,
  now: number = Date.now(),
  format?: string,
  show?: EpisodeLengthShow
): { episode: Episode; opensAt: number } | null => {
  for (const e of getRealEpisodes(season)) {
    if (!e.airDate || new Date(e.airDate).getTime() <= now) continue;
    const opensAt = getPreviousEpisodeEndMs(e, season, show);
    if (opensAt <= now) return null;
    return isPredictionOpen(e, season, rankingMode, opensAt, format, show) ? { episode: e, opensAt } : null;
  }
  return null;
};

// Episodes that have already aired (prediction window closed), newest first.
export const getAiredEpisodes = (season: Season, now: number = Date.now()): Episode[] =>
  getRealEpisodes(season)
    .filter((e) => !!e.airDate && new Date(e.airDate).getTime() <= now)
    .reverse();

// Seeds the order from the saved prediction, keeping only contestants still
// in it, then appends anyone missing in roster order.
export const seedFinaleOrder = (contestants: { id: string }[], saved: string[]): string[] => {
  const ids = contestants.map((c) => c.id);
  const kept = saved.filter((id) => ids.includes(id));
  return [...kept, ...ids.filter((id) => !kept.includes(id))];
};

// "A", "A and B", "A, B and C".
export const formatNameList = (names: string[]): string =>
  names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;

export interface PredictionStanding {
  contestantId: string;
  votes: number;
  // Share of predictors who picked them (0-1). Can sum past 1 when an
  // episode eliminates several contestants and everyone picks several.
  percent: number;
  // 1 = most predicted to go home (finale: to win). Competition ranking
  // (1, 2, 2, 4), except that everyone tied for last gets the lowest
  // possible rank, the number of contestants still in, unless everyone is tied.
  rank: number;
}

// Standings for one aired episode: every contestant still in going into it
// (zero-vote ones included), most votes first, then by name.
export const getPredictionStandings = (
  agg: Pick<PredictionInsightsEpisode, "predictorCount" | "votes">,
  remaining: Pick<Contestant, "id" | "name">[]
): PredictionStanding[] => {
  const rows = remaining
    .map((c) => ({ contestantId: c.id, name: c.name, votes: agg.votes[c.id] ?? 0 }))
    .sort((a, b) => b.votes - a.votes || a.name.localeCompare(b.name));
  const lowest = rows.length ? rows[rows.length - 1].votes : 0;
  const allTied = rows.every((r) => r.votes === rows[0]?.votes);
  return rows.map((r) => ({
    contestantId: r.contestantId,
    votes: r.votes,
    percent: agg.predictorCount > 0 ? r.votes / agg.predictorCount : 0,
    rank: !allTied && r.votes === lowest
      ? rows.length
      : rows.findIndex((x) => x.votes === r.votes) + 1,
  }));
};

export interface FinaleStanding {
  contestantId: string;
  // Mean predicted placement (1 = winner) over the predictions that placed
  // them; null when nobody did.
  averagePlacement: number | null;
  // Share of predictors (0-1) who put them 1st, 2nd, 3rd and 4th or lower.
  // Sums to 1 unless some predictions left them out.
  shares: [number, number, number, number];
}

// A finale's consensus order: everyone still in going into it, lowest average
// predicted placement first (then more winner picks, then by name), with
// nobody-placed contestants last.
export const getFinaleStandings = (
  agg: Pick<PredictionInsightsEpisode, "predictorCount" | "votes" | "placementVotes">,
  remaining: Pick<Contestant, "id" | "name">[]
): FinaleStanding[] => {
  // A backend older than placementVotes only sent winner picks: treat them
  // as 1st places so the column still shows something sensible.
  const placementVotes = agg.placementVotes ??
    Object.fromEntries(Object.entries(agg.votes).map(([id, n]) => [id, [n]]));
  const share = (n: number) => (agg.predictorCount > 0 ? n / agg.predictorCount : 0);
  return remaining
    .map((c) => {
      const counts = placementVotes[c.id] ?? [];
      const total = counts.reduce((sum, n) => sum + n, 0);
      const weighted = counts.reduce((sum, n, i) => sum + n * (i + 1), 0);
      const rest = counts.slice(3).reduce((sum, n) => sum + n, 0);
      return {
        name: c.name,
        standing: {
          contestantId: c.id,
          averagePlacement: total > 0 ? weighted / total : null,
          shares: [share(counts[0] ?? 0), share(counts[1] ?? 0), share(counts[2] ?? 0), share(rest)],
        } as FinaleStanding,
      };
    })
    .sort((a, b) =>
      (a.standing.averagePlacement ?? Infinity) - (b.standing.averagePlacement ?? Infinity) ||
      b.standing.shares[0] - a.standing.shares[0] ||
      a.name.localeCompare(b.name)
    )
    .map((r) => r.standing);
};

// 1.4 -> "1.4", 2 -> "2"
export const formatAveragePlacement = (avg: number) => String(Math.round(avg * 10) / 10);

// Contestants still in going into an episode, as roster entries.
export const getRemainingContestants = (season: Season, episodeNumber: number): Contestant[] => {
  const ids = new Set(
    getRemainingContestantIds(season.contestants.map((c) => c.id), getSeasonEliminations(season), episodeNumber)
  );
  return season.contestants.filter((c) => ids.has(c.id));
};

// episodeNumber -> a contestant's "predicted to go home" rank, for the trend
// chart's line. The finale is left out: its rank means "predicted to win",
// the opposite way round, so it's plotted as getPredictedPlacementFor instead.
export const getPredictionRanksFor = (
  contestantId: string,
  season: Season,
  insights: PredictionInsightsEpisode[]
): Map<number, number> => {
  const ranks = new Map<number, number>();
  for (const agg of insights) {
    // The finale ranks who wins and pre-season picks Traitors, so neither is
    // a "predicted to go home" rank.
    if (agg.predictorCount === 0 || agg.isFinale || agg.episodeNumber === 0) continue;
    const standing = getPredictionStandings(agg, getRemainingContestants(season, agg.episodeNumber))
      .find((s) => s.contestantId === contestantId);
    if (standing) ranks.set(agg.episodeNumber, standing.rank);
  }
  return ranks;
};

// 0.625 -> "63%"
export const formatPercent = (percent: number) => `${Math.round(percent * 100)}%`;

export interface PredictedPlacement {
  episodeNumber: number;
  // Mean predicted placement across finale predictions (1 = winner).
  averagePlacement: number;
  // Their spot in the consensus order (getFinaleStandings), 1-based.
  position: number;
}

// A finalist's predicted placement, for the trend chart's finale marker.
// Null when nobody predicted the finale or nobody placed them.
export const getPredictedPlacementFor = (
  contestantId: string,
  season: Season,
  insights: PredictionInsightsEpisode[]
): PredictedPlacement | null => {
  const agg = insights.find((a) => a.isFinale && a.predictorCount > 0);
  // A Traitors finale predicts a team, not placements.
  if (!agg || agg.teamVotes) return null;
  const standings = getFinaleStandings(agg, getRemainingContestants(season, agg.episodeNumber));
  const index = standings.findIndex((s) => s.contestantId === contestantId);
  const averagePlacement = standings[index]?.averagePlacement;
  if (averagePlacement == null) return null;
  return { episodeNumber: agg.episodeNumber, averagePlacement, position: index + 1 };
};

// The Traitors: "Faithfuls" / "Traitors".
export const formatTeam = (team: Team) => (team === "TRAITOR" ? "Traitors" : "Faithfuls");

// Whether a predicted finale place is right for a finalist who actually
// placed actualPlacement, shared by tiedCount finalists. A tie covers every
// place it spans: co-runners-up (two at 2) make a predicted 2nd or 3rd right.
export const isPlacementMatch = (predictedPlace: number, actualPlacement: number, tiedCount = 1) =>
  predictedPlace >= actualPlacement && predictedPlace <= actualPlacement + Math.max(tiedCount, 1) - 1;

// The Traitors: the team that won the finale, from its placement-1 (WINNER)
// rows and each winner's team as of the finale. Null until results are in,
// or if the winners' teams are unknown or mixed (shouldn't happen).
export const getWinningTeam = (episode: Episode, season: Season): Team | null => {
  const byId = new Map(season.contestants.map((c) => [c.id, c]));
  const teams = new Set(
    getEpisodeEliminations(episode)
      .filter((e) => e.placement === 1)
      .map((e) => {
        const c = byId.get(e.contestantId);
        return c ? getTeamAsOf(c, episode.episodeNumber, season) : null;
      })
  );
  if (teams.size !== 1) return null;
  const [team] = teams;
  return team ?? null;
};

// The Traitors: a team's share of finale predictions (0-1).
export const getTeamShares = (agg: Pick<PredictionInsightsEpisode, "predictorCount" | "teamVotes">): Record<Team, number> => {
  const share = (n: number) => (agg.predictorCount > 0 ? n / agg.predictorCount : 0);
  return { FAITHFUL: share(agg.teamVotes?.FAITHFUL ?? 0), TRAITOR: share(agg.teamVotes?.TRAITOR ?? 0) };
};

// The Traitors: the season's pre-season row, if it has one.
export const getPreSeasonEpisode = (season: Season): Episode | null =>
  (season.episodes ?? []).find((e) => e.isPreSeason) ?? null;

// The Traitors: who started the game as a Traitor (recruits don't count).
// Null until an admin has set any contestant's team, i.e. not revealed yet.
// The Traitors: who can be picked to be murdered in an episode. Only the
// Traitors murder, and only Faithfuls, so anyone on the Traitors' side is
// out. Judged as of the previous episode: a murder logged on episode N
// happened at the end of N-1 (see the reveal-episode rule), so a player
// recruited in N-1 is already a Traitor, while one recruited in N isn't
// known yet when the prediction is made. No team set counts as a Faithful,
// as for the Winner ranking (episode 1 reveals the Traitors and admins only
// mark those). **Duplicated by hand** as murderableIds in
// backend/src/routes/predictions.ts.
export const getMurderableIds = (
  contestants: Pick<Contestant, "id" | "team" | "recruitedEpisodeId">[],
  episodeNumber: number,
  season: Pick<Season, "episodes">
): Set<string> =>
  new Set(contestants.filter((c) => getWinnerGroupTeam(c, episodeNumber - 1, season) !== "TRAITOR").map((c) => c.id));

export const getOriginalTraitorIds = (season: Season): Set<string> | null => {
  if (!season.contestants.some((c) => c.team)) return null;
  return new Set(season.contestants.filter((c) => c.team === "TRAITOR" && !c.recruitedEpisodeId).map((c) => c.id));
};

// Episodes for a Past episodes list, newest first: every aired episode, plus
// (on a Traitors show) the pre-season Traitor picks once they've closed,
// listed last since they came first.
export const getHistoryEpisodes = (
  season: Season,
  show: { format?: string } | null | undefined,
  now: number = Date.now()
): Episode[] => {
  // A Traitors show's first episode never has a prediction (see
  // isPredictionOpen), so it has no row.
  const firstId = getRealEpisodes(season)[0]?.id;
  const aired = getAiredEpisodes(season, now).filter((e) => show?.format !== "TRAITORS" || e.id !== firstId);
  const pre = getPreSeasonEpisode(season);
  const showPre = show?.format === "TRAITORS" && !!pre && !!season.startDate && !isPreSeasonOpen(season, now)
    && new Date(season.startDate).getTime() <= now;
  return showPre && pre ? [...aired, pre] : aired;
};
