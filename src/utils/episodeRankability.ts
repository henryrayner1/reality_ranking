import type { Episode, Season, Show } from "./Constants";

// An episode's length: its own (Episode.lengthMinutes, set in Admin for
// outliers like a two-hour finale), else its show's default
// (Show.episodeLengthMinutes), else an hour. Ranking for an episode opens
// once it has finished (airDate + length), and so does the next episode's
// prediction. Kept in sync by hand with backend/src/utils/episodeRankability.ts.
export const DEFAULT_EPISODE_LENGTH_MINUTES = 60;

export type EpisodeLengthShow = { episodeLengthMinutes?: number | null } | null | undefined;

export const getEpisodeLengthMinutes = (
  episode: { lengthMinutes?: number | null },
  show?: EpisodeLengthShow
): number => episode.lengthMinutes ?? show?.episodeLengthMinutes ?? DEFAULT_EPISODE_LENGTH_MINUTES;

// When the episode finishes airing. Episodes with no airDate are treated as
// "never finished" (never rankable) rather than "always" — the admin form
// requires an air date in practice, so this only matters for hypothetical
// bad data, and failing closed never leaks a spoiler.
export const getEpisodeEndMs = (
  episode: { airDate?: string | null; lengthMinutes?: number | null },
  show?: EpisodeLengthShow
): number => {
  if (!episode.airDate) return Infinity;
  const airTimeMs = new Date(episode.airDate).getTime();
  if (Number.isNaN(airTimeMs)) return Infinity;
  return airTimeMs + getEpisodeLengthMinutes(episode, show) * 60_000;
};

// Ranking opens once the episode has finished.
export const getEpisodeRankingOpensAt = (
  episode: Pick<Episode, "airDate" | "lengthMinutes">,
  show?: EpisodeLengthShow
): number => getEpisodeEndMs(episode, show);

export const isEpisodeRankableNow = (
  episode: Pick<Episode, "airDate" | "lengthMinutes">,
  show?: EpisodeLengthShow,
  now: number = Date.now()
): boolean => now >= getEpisodeEndMs(episode, show);

// DAILY-mode shows rank on an America/New_York (Eastern) calendar day, not
// per-episode — chosen since Big Brother (the first daily show) airs on a US
// schedule. Kept in sync by hand with backend/src/utils/dailyEpisode.ts,
// which duplicates this exact timezone math — check both if this ever
// changes. Uses Intl.DateTimeFormat rather than a fixed UTC offset so DST
// transitions (Eastern flips between UTC-5 and UTC-4) are handled correctly.
const DAILY_TIME_ZONE = "America/New_York";

const dayKeyFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: DAILY_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export const getTodayDayKey = (now: number = Date.now()): string =>
  dayKeyFormatter.format(new Date(now)); // "YYYY-MM-DD" in America/New_York

const zonedPartsFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: DAILY_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

// ms to add to a UTC instant to get its America/New_York wall-clock reading
// (expressed as if that reading were itself a UTC timestamp). Negative
// during both EST (-5h) and EDT (-4h), since Eastern is behind UTC.
const getZonedOffsetMs = (instantMs: number): number => {
  const parts = zonedPartsFormatter.formatToParts(new Date(instantMs)).reduce<Record<string, string>>((acc, p) => {
    if (p.type !== "literal") acc[p.type] = p.value;
    return acc;
  }, {});
  const asUTC = Date.UTC(
    Number(parts.year), Number(parts.month) - 1, Number(parts.day),
    Number(parts.hour), Number(parts.minute), Number(parts.second)
  );
  return asUTC - instantMs;
};

// UTC epoch ms of America/New_York midnight (00:00:00) on the given
// calendar date. Two-pass offset correction so this stays correct across a
// DST transition, not just a naive UTC-guess +/- a fixed offset.
const getZonedMidnightMs = (year: number, month: number, day: number): number => {
  const guess = Date.UTC(year, month - 1, day, 0, 0, 0);
  const offset = getZonedOffsetMs(guess);
  let target = guess - offset;
  const offsetAtTarget = getZonedOffsetMs(target);
  if (offsetAtTarget !== offset) target = guess - offsetAtTarget;
  return target;
};

// Exposed so the admin "premiere date" input (a plain date, no timezone)
// can be stored as Eastern midnight rather than UTC midnight — otherwise a
// UTC-midnight timestamp reads as the *previous* Eastern evening, which
// would open the daily-ranking gate a day early. See AdminSeasons.tsx.
export const dayKeyToEasternMidnightMs = (dayKey: string): number => {
  const [y, m, d] = dayKey.split("-").map(Number);
  return getZonedMidnightMs(y, m, d);
};

export const isDailyRankable = (
  dayKey: string | null | undefined,
  now: number = Date.now()
): boolean => {
  if (!dayKey) return false;
  // Once a day's row opens it stays rankable forever after, mirroring
  // isEpisodeRankableNow — otherwise past days drop out of rankableEpisodes
  // entirely instead of surfacing as read-only pastRankings columns.
  return dayKey <= getTodayDayKey(now);
};

// Next America/New_York-midnight timestamp after `now` — when today's daily
// ranking resets and a fresh day's row opens up.
export const getDailyResetAt = (now: number = Date.now()): number => {
  const [y, m, d] = getTodayDayKey(now).split("-").map(Number);
  return getZonedMidnightMs(y, m, d + 1);
};

export const isRankableNow = (
  episode: Pick<Episode, "airDate" | "dayKey" | "lengthMinutes">,
  rankingMode: "EPISODE" | "DAILY",
  show?: EpisodeLengthShow,
  now: number = Date.now()
): boolean =>
  rankingMode === "DAILY"
    ? isDailyRankable(episode.dayKey, now)
    : isEpisodeRankableNow(episode, show, now);

export const formatDuration = (ms: number): string => {
  if (ms <= 0) return "0m";
  const totalMinutes = Math.floor(ms / 60_000);
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const minutes = totalMinutes % 60;
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}m`;
};

// A season with an endDate stops accepting rankings at that exact moment
// (date + time, chosen by an admin) — independent of whether an individual
// episode is open (isRankableNow) or backfilled. No endDate => never ends.
// Kept in sync by hand with backend/src/utils/episodeRankability.ts.
export const isSeasonEnded = (
  season: { endDate?: string | null } | null | undefined,
  now: number = Date.now()
): boolean => {
  if (!season?.endDate) return false;
  const endMs = new Date(season.endDate).getTime();
  return !Number.isNaN(endMs) && now >= endMs;
};

// A user can edit their own submitted ranking until the next real episode
// (the lowest-numbered later non-pre-season episode with an airDate) airs, so
// a correction still counts going into that episode, like predictions. A
// pre-season ranking's next episode is episode 1; a DAILY day row's next is
// the following day's Eastern midnight. With no later episode scheduled the
// ranking is locked (null deadline). Admins bypass this on the server.
// Kept in sync by hand with backend/src/utils/episodeRankability.ts.
export const getRankingEditDeadlineMs = (
  episode: { episodeNumber: number },
  season: { episodes?: { episodeNumber: number; isPreSeason?: boolean; airDate?: string | Date | null }[] } | null | undefined
): number | null => {
  const next = (season?.episodes ?? [])
    .filter((e) => !e.isPreSeason && !!e.airDate && e.episodeNumber > episode.episodeNumber)
    .sort((a, b) => a.episodeNumber - b.episodeNumber)[0];
  if (!next) return null;
  const ms = new Date(next.airDate as string | Date).getTime();
  return Number.isNaN(ms) ? null : ms;
};

export const isRankingEditOpen = (
  episode: { episodeNumber: number },
  season: { endDate?: string | null; episodes?: { episodeNumber: number; isPreSeason?: boolean; airDate?: string | Date | null }[] } | null | undefined,
  now: number = Date.now()
): boolean => {
  const deadline = getRankingEditDeadlineMs(episode, season);
  return deadline != null && now < deadline && !isSeasonEnded(season, now);
};

// How long after a finale airs its column keeps showing "results pending"
// while no results have been entered. Older ended seasons that never had
// finale results logged would otherwise show as pending forever.
export const FINALE_RESULTS_PENDING_MS = 7 * 24 * 60 * 60 * 1000;

// A season's finale is the episode an admin marked as one (Episode.isFinale).
// Seasons without a marked finale fall back to their last real episode once
// the season has an end date.
export const getFinaleEpisode = (season: { endDate?: string | null; episodes?: Episode[] } | null | undefined): Episode | null => {
  const marked = (season?.episodes ?? []).find((episode) => episode.isFinale && !episode.isPreSeason);
  if (marked) return marked;
  if (!season?.endDate) return null;
  const episodes = (season.episodes ?? []).filter((episode) => !episode.isPreSeason);
  if (episodes.length === 0) return null;
  return episodes.reduce((last, episode) => (episode.episodeNumber > last.episodeNumber ? episode : last));
};

// True from the moment the finale starts (rankings close at the season's end
// date) until any result for it is logged, capped at FINALE_RESULTS_PENDING_MS
// after it aired. The Ranking page shows the finale column with a "pending"
// label during this time instead of a faded carried-over order.
export const isFinaleResultsPending = (
  season: { endDate?: string | null; episodes?: Episode[] } | null | undefined,
  now: number = Date.now()
): boolean => {
  const finale = getFinaleEpisode(season);
  if (!finale || !isSeasonEnded(season, now)) return false;
  if ((finale.eliminations?.length ?? 0) > 0) return false;
  const airedMs = finale.airDate
    ? new Date(finale.airDate).getTime()
    : finale.dayKey ? dayKeyToEasternMidnightMs(finale.dayKey) : NaN;
  if (Number.isNaN(airedMs) || now < airedMs) return false;
  return now - airedMs < FINALE_RESULTS_PENDING_MS;
};

// Pre-season ranking (the season's Episode.isPreSeason row, episodeNumber 0)
// is open from the season's startDate until its first real episode airs: the
// earliest airDate among its other episodes (DAILY day rows carry their
// Eastern-midnight airDate too), or its premiereDate, whichever comes first.
// With nothing scheduled yet it stays open. No startDate => no pre-season.
// Kept in sync by hand with backend/src/utils/episodeRankability.ts.
export const PRE_SEASON_EPISODE_NUMBER = 0;

type PreSeasonSeason = {
  startDate?: string | null;
  premiereDate?: string | null;
  episodes?: Pick<Episode, "airDate" | "isPreSeason">[];
};

export const getFirstAirMs = (season: PreSeasonSeason): number => {
  const times = [season.premiereDate, ...(season.episodes ?? []).filter((e) => !e.isPreSeason).map((e) => e.airDate)]
    .filter((d): d is string => !!d)
    .map((d) => new Date(d).getTime())
    .filter((ms) => !Number.isNaN(ms));
  return times.length ? Math.min(...times) : Infinity;
};

// The column shows from startDate on, staying visible (locked) after it closes.
export const isPreSeasonVisible = (season: PreSeasonSeason | null | undefined, now: number = Date.now()): boolean => {
  if (!season?.startDate) return false;
  const startMs = new Date(season.startDate).getTime();
  return !Number.isNaN(startMs) && now >= startMs;
};

export const isPreSeasonOpen = (season: PreSeasonSeason | null | undefined, now: number = Date.now()): boolean =>
  !!season && isPreSeasonVisible(season, now) && now < getFirstAirMs(season);

// Column heading / chip label for an episode number ("Pre" for pre-season).
export const formatEpisodeHeading = (episodeNumber: number): string =>
  episodeNumber === PRE_SEASON_EPISODE_NUMBER ? "Pre" : String(episodeNumber);

// The show's current season (Show.currentSeasonId), falling back to its
// highest-numbered season if that id is missing, e.g. for the few minutes
// a newly deployed frontend talks to a backend that doesn't send it yet.
export const getCurrentSeason = (show: Show | null | undefined): Season | null => {
  const seasons = show?.seasons ?? [];
  return (
    seasons.find((s) => s.id === show?.currentSeasonId) ??
    seasons.reduce<Season | null>((max, s) => (!max || s.seasonNumber > max.seasonNumber ? s : max), null)
  );
};

// Airing = the show has a current season that hasn't passed its end date,
// the same rule as Admin's "(airing)" / "(ended)" season labels. A current
// season with no endDate counts as airing indefinitely.
export const isShowAiring = (show: Show, now: number = Date.now()): boolean => {
  const currentSeason = show.seasons?.find((s) => s.id === show.currentSeasonId);
  return !!currentSeason && !isSeasonEnded(currentSeason, now);
};

// Shows split into "Currently airing" then "Not currently airing", each A–Z,
// leaving out an empty group. Used by the homepage cards and ShowSelect.
export const groupShowsByAiring = (shows: Show[], now: number = Date.now()): { title: string; shows: Show[] }[] => {
  const byName = (a: Show, b: Show) => a.name.localeCompare(b.name);
  return [
    { title: "Currently airing", shows: shows.filter((s) => isShowAiring(s, now)).sort(byName) },
    { title: "Not currently airing", shows: shows.filter((s) => !isShowAiring(s, now)).sort(byName) },
  ].filter((group) => group.shows.length > 0);
};
