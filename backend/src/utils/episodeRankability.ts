import { getTodayDayKey } from "./dailyEpisode.js";

// Kept in sync by hand with src/utils/episodeRankability.ts on the frontend.
// If this drifts, the two apps disagree about when an episode opens for
// ranking. An episode's length is its own lengthMinutes, else its show's
// episodeLengthMinutes, else an hour; ranking opens once it has finished.
export const DEFAULT_EPISODE_LENGTH_MINUTES = 60;

export type EpisodeLengthShow = { episodeLengthMinutes?: number | null } | null | undefined;

export const getEpisodeLengthMinutes = (
  episode: { lengthMinutes?: number | null },
  show?: EpisodeLengthShow
): number => episode.lengthMinutes ?? show?.episodeLengthMinutes ?? DEFAULT_EPISODE_LENGTH_MINUTES;

// When the episode finishes airing; no airDate => never (never rankable).
export const getEpisodeEndMs = (
  episode: { airDate?: Date | string | null; lengthMinutes?: number | null },
  show?: EpisodeLengthShow
): number => {
  if (!episode.airDate) return Infinity;
  const airTimeMs = new Date(episode.airDate).getTime();
  if (Number.isNaN(airTimeMs)) return Infinity;
  return airTimeMs + getEpisodeLengthMinutes(episode, show) * 60_000;
};

export const isEpisodeRankableNow = (
  episode: { airDate?: Date | string | null; lengthMinutes?: number | null },
  show?: EpisodeLengthShow,
  now: number = Date.now()
): boolean => now >= getEpisodeEndMs(episode, show);

// DAILY-mode shows: rankable once the row's dayKey has opened (today or
// earlier, America/New_York calendar day) — stays rankable afterward,
// mirroring isEpisodeRankableNow, so a user can still submit for a past day
// they haven't ranked yet.
export const isDailyRankable = (
  dayKey: string | null | undefined,
  now: number = Date.now()
): boolean => {
  if (!dayKey) return false;
  return dayKey <= getTodayDayKey(new Date(now));
};

export const isRankableNow = (
  episode: { airDate: Date | string | null; dayKey?: string | null; lengthMinutes?: number | null },
  rankingMode: "EPISODE" | "DAILY",
  show?: EpisodeLengthShow,
  now: number = Date.now()
): boolean =>
  rankingMode === "DAILY"
    ? isDailyRankable(episode.dayKey, now)
    : isEpisodeRankableNow(episode, show, now);

// A season with an endDate stops accepting rankings at that exact moment
// (date + time, chosen by an admin) — independent of whether an individual
// episode is open (isRankableNow) or backfilled. No endDate => never ends.
// Kept in sync by hand with src/utils/episodeRankability.ts on the frontend.
export const isSeasonEnded = (
  season: { endDate?: Date | string | null },
  now: number = Date.now()
): boolean => {
  if (!season.endDate) return false;
  const endMs = new Date(season.endDate).getTime();
  return !Number.isNaN(endMs) && now >= endMs;
};

// Pre-season ranking (the season's Episode.isPreSeason row) is open from the
// season's startDate until its first real episode airs: the earliest airDate
// among its other episodes (DAILY day rows carry their Eastern-midnight
// airDate too), or its premiereDate, whichever comes first. With nothing
// scheduled yet it stays open. No startDate => no pre-season at all.
// Kept in sync by hand with src/utils/episodeRankability.ts on the frontend.
export const getFirstAirMs = (season: {
  premiereDate?: Date | string | null;
  episodes: { airDate: Date | string | null; isPreSeason?: boolean }[];
}): number => {
  const times = [season.premiereDate, ...season.episodes.filter((e) => !e.isPreSeason).map((e) => e.airDate)]
    .filter((d): d is Date | string => !!d)
    .map((d) => new Date(d).getTime())
    .filter((ms) => !Number.isNaN(ms));
  return times.length ? Math.min(...times) : Infinity;
};

export const isPreSeasonOpen = (
  season: {
    startDate?: Date | string | null;
    premiereDate?: Date | string | null;
    episodes: { airDate: Date | string | null; isPreSeason?: boolean }[];
  },
  now: number = Date.now()
): boolean => {
  if (!season.startDate) return false;
  const startMs = new Date(season.startDate).getTime();
  if (Number.isNaN(startMs) || now < startMs) return false;
  return now < getFirstAirMs(season);
};

// A user can edit their own submitted ranking until the next real episode
// (the lowest-numbered later non-pre-season episode with an airDate) airs.
// No later episode scheduled => locked. Admins bypass this.
// Kept in sync by hand with src/utils/episodeRankability.ts on the frontend.
export const getRankingEditDeadlineMs = (
  episode: { episodeNumber: number },
  season: { episodes: { episodeNumber: number; isPreSeason?: boolean; airDate: Date | string | null }[] }
): number | null => {
  const next = season.episodes
    .filter((e) => !e.isPreSeason && !!e.airDate && e.episodeNumber > episode.episodeNumber)
    .sort((a, b) => a.episodeNumber - b.episodeNumber)[0];
  if (!next) return null;
  const ms = new Date(next.airDate as Date | string).getTime();
  return Number.isNaN(ms) ? null : ms;
};

export const isRankingEditOpen = (
  episode: { episodeNumber: number },
  season: { endDate?: Date | string | null; episodes: { episodeNumber: number; isPreSeason?: boolean; airDate: Date | string | null }[] },
  now: number = Date.now()
): boolean => {
  const deadline = getRankingEditDeadlineMs(episode, season);
  return deadline != null && now < deadline && !isSeasonEnded(season, now);
};
