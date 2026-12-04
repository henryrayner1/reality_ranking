import { getEpisodeEndMs, getFirstAirMs, isPreSeasonOpen, isSeasonEnded, type EpisodeLengthShow } from "./episodeRankability.js";

// Kept in sync by hand with src/utils/predictions.ts on the frontend. If the
// two drift, the page offers a prediction the server then rejects (or hides
// one it would accept).

type PredictionEpisode = {
  airDate: Date | string | null;
  isPreSeason?: boolean;
  isFinale?: boolean;
  eliminationCount?: number;
  episodeNumber?: number;
};

type PredictionSeason = {
  premiereDate?: Date | string | null;
  endDate?: Date | string | null;
  episodes: { airDate: Date | string | null; isPreSeason?: boolean; episodeNumber?: number; lengthMinutes?: number | null }[];
};

// When the episode before this one finishes airing (air time plus length),
// or -Infinity if there's no earlier scheduled episode: the next episode's
// prediction only opens then. Same as the frontend's getPreviousEpisodeEndMs.
export const getPreviousEpisodeEndMs = (
  episode: PredictionEpisode,
  season: PredictionSeason,
  show?: EpisodeLengthShow
): number => {
  if (episode.episodeNumber == null) return -Infinity;
  const prev = season.episodes
    .filter((e) => !e.isPreSeason && !!e.airDate && e.episodeNumber != null && e.episodeNumber < episode.episodeNumber!)
    .sort((a, b) => b.episodeNumber! - a.episodeNumber!)[0];
  return prev ? getEpisodeEndMs(prev, show) : -Infinity;
};

// A prediction can be made (or changed) for an episode of a "By episode"
// show from when the previous episode finishes until the moment it airs, as
// long as somebody actually leaves in it (eliminationCount > 0) or it's the
// finale, and the season hasn't ended. DAILY shows aren't supported.
export const isPredictionOpen = (
  episode: PredictionEpisode,
  season: PredictionSeason,
  rankingMode: "EPISODE" | "DAILY",
  now: number = Date.now(),
  format?: string,
  show?: EpisodeLengthShow
): boolean => {
  if (rankingMode !== "EPISODE") return false;
  if (episode.isPreSeason || !episode.airDate) return false;
  const airMs = new Date(episode.airDate).getTime();
  if (Number.isNaN(airMs) || now >= airMs) return false;
  if (now < getPreviousEpisodeEndMs(episode, season, show)) return false;
  if (isSeasonEnded(season, now)) return false;
  // The Traitors: nothing is predictable until the first episode has aired
  // (the pre-season Traitor picks are the only prediction before then).
  if (format === "TRAITORS" && now < getFirstAirMs(season)) return false;
  return !!episode.isFinale || (episode.eliminationCount ?? 1) > 0;
};

// The Traitors: the pre-season "Who will be the Traitors??" prediction is made on
// the season's pre-season Episode row (episodeNumber 0), whose
// eliminationCount is how many Traitors to pick. It's open while pre-season
// ranking is (from the season's startDate until the first episode airs).
export const isTraitorPicksOpen = (
  episode: { isPreSeason?: boolean; eliminationCount?: number },
  season: Parameters<typeof isPreSeasonOpen>[0] & { endDate?: Date | string | null },
  show: { format: string; rankingMode: "EPISODE" | "DAILY" },
  now: number = Date.now()
): boolean =>
  show.format === "TRAITORS" &&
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
