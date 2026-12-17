import { FINALE_RESULTS_PENDING_MS, formatEpisodeHeading, getEpisodeLengthMinutes, getEpisodeRankingOpensAt, isRankableNow, getCurrentSeason, getFinaleEpisode, getFirstAirMs, isFinaleResultsPending, isPreSeasonOpen, isPreSeasonVisible, getRankingEditDeadlineMs, isRankingEditOpen } from "./episodeRankability";
import type { Episode, Season, Show } from "./Constants";

const START = "2026-01-01T00:00:00.000Z";
const FIRST_AIR = "2026-02-01T00:00:00.000Z";
const ms = (iso: string) => new Date(iso).getTime();
const preSeason = { airDate: undefined, isPreSeason: true };

describe("pre-season rankability", () => {
  const season = {
    startDate: START,
    episodes: [preSeason, { airDate: "2026-03-01T00:00:00.000Z" }, { airDate: FIRST_AIR }],
  };

  it("has no pre-season without a startDate", () => {
    expect(isPreSeasonVisible({ episodes: [] }, ms(FIRST_AIR))).toBe(false);
    expect(isPreSeasonOpen({ episodes: [] }, ms(FIRST_AIR))).toBe(false);
  });

  it("is hidden and closed before the startDate", () => {
    const before = ms(START) - 1;
    expect(isPreSeasonVisible(season, before)).toBe(false);
    expect(isPreSeasonOpen(season, before)).toBe(false);
  });

  it("is open from the startDate until the earliest real episode airs", () => {
    expect(isPreSeasonOpen(season, ms(START))).toBe(true);
    expect(isPreSeasonOpen(season, ms(FIRST_AIR) - 1)).toBe(true);
  });

  it("locks, but stays visible, once the first episode airs", () => {
    expect(isPreSeasonOpen(season, ms(FIRST_AIR))).toBe(false);
    expect(isPreSeasonVisible(season, ms(FIRST_AIR))).toBe(true);
  });

  it("locks at the premiere date when that comes before any episode row (DAILY)", () => {
    const daily = { startDate: START, premiereDate: "2026-01-15T05:00:00.000Z", episodes: [preSeason] };
    expect(getFirstAirMs(daily)).toBe(ms("2026-01-15T05:00:00.000Z"));
    expect(isPreSeasonOpen(daily, ms("2026-01-15T05:00:00.000Z"))).toBe(false);
  });

  it("stays open with nothing scheduled yet", () => {
    expect(getFirstAirMs({ episodes: [preSeason] })).toBe(Infinity);
    expect(isPreSeasonOpen({ startDate: START, episodes: [preSeason] }, ms("2030-01-01T00:00:00.000Z"))).toBe(true);
  });

  it("labels the pre-season column 'Pre'", () => {
    expect(formatEpisodeHeading(0)).toBe("Pre");
    expect(formatEpisodeHeading(3)).toBe("3");
  });
});

describe("isFinaleResultsPending", () => {
  const FINALE_AIR = "2026-11-25T01:00:00.000Z";
  const episodes: Episode[] = [
    { id: "pre", episodeNumber: 0, seasonId: "s", isPreSeason: true },
    { id: "e10", episodeNumber: 10, seasonId: "s", airDate: "2026-11-18T01:00:00.000Z", eliminations: [{} as never] },
    { id: "e11", episodeNumber: 11, seasonId: "s", airDate: FINALE_AIR, eliminations: [] },
  ];
  const season = { endDate: FINALE_AIR, episodes };

  it("is pending from the finale's start until results are logged", () => {
    expect(isFinaleResultsPending(season, ms(FINALE_AIR) - 1)).toBe(false);
    expect(isFinaleResultsPending(season, ms(FINALE_AIR))).toBe(true);
    expect(isFinaleResultsPending(season, ms(FINALE_AIR) + 3 * 60 * 60 * 1000)).toBe(true);
  });

  it("stops once any finale result is logged", () => {
    const withResults = { ...season, episodes: episodes.map((e) => (e.id === "e11" ? { ...e, eliminations: [{} as never] } : e)) };
    expect(isFinaleResultsPending(withResults, ms(FINALE_AIR) + 1000)).toBe(false);
  });

  it("gives up after a week, so old seasons without results aren't pending forever", () => {
    expect(isFinaleResultsPending(season, ms(FINALE_AIR) + FINALE_RESULTS_PENDING_MS)).toBe(false);
  });

  it("needs an end date to know which episode is the finale", () => {
    expect(isFinaleResultsPending({ episodes }, ms(FINALE_AIR) + 1000)).toBe(false);
  });
});

describe("getFinaleEpisode", () => {
  const episodes: Episode[] = [
    { id: "e1", episodeNumber: 1, seasonId: "s" },
    { id: "e2", episodeNumber: 2, seasonId: "s", isFinale: true },
    { id: "e3", episodeNumber: 3, seasonId: "s" },
  ];

  it("uses the episode marked as the finale, even without an end date", () => {
    expect(getFinaleEpisode({ episodes })?.id).toBe("e2");
  });

  it("falls back to the last episode of a season with an end date", () => {
    const unmarked = episodes.map((e) => ({ ...e, isFinale: false }));
    expect(getFinaleEpisode({ episodes: unmarked, endDate: "2026-01-01T00:00:00.000Z" })?.id).toBe("e3");
    expect(getFinaleEpisode({ episodes: unmarked })).toBeNull();
  });
});

describe("getCurrentSeason", () => {
  const season = (id: string, seasonNumber: number) => ({ id, showId: "s1", seasonNumber, contestants: [] }) as Season;
  const seasons = [season("se18", 18), season("se19", 19)];

  it("returns the season Show.currentSeasonId points at, even when a later one exists", () => {
    const show: Show = { id: "s1", name: "Drag Race", seasons, currentSeasonId: "se18" };
    expect(getCurrentSeason(show)?.id).toBe("se18");
  });

  it("falls back to the highest-numbered season when currentSeasonId is missing", () => {
    expect(getCurrentSeason({ id: "s1", name: "Drag Race", seasons })?.id).toBe("se19");
  });

  it("returns null for a show with no seasons, or no show", () => {
    expect(getCurrentSeason({ id: "s1", name: "Drag Race", seasons: [], currentSeasonId: null })).toBeNull();
    expect(getCurrentSeason(undefined)).toBeNull();
  });
});

describe("episode length", () => {
  const air = "2026-03-01T01:00:00.000Z";

  it("uses the episode's own length, else the show's default, else an hour", () => {
    expect(getEpisodeLengthMinutes({ lengthMinutes: 120 }, { episodeLengthMinutes: 90 })).toBe(120);
    expect(getEpisodeLengthMinutes({ lengthMinutes: null }, { episodeLengthMinutes: 90 })).toBe(90);
    expect(getEpisodeLengthMinutes({}, undefined)).toBe(60);
  });

  it("opens ranking once the episode has finished", () => {
    const show = { episodeLengthMinutes: 90 };
    expect(getEpisodeRankingOpensAt({ airDate: air }, show)).toBe(ms(air) + 90 * 60_000);
    expect(isRankableNow({ airDate: air }, "EPISODE", show, ms(air) + 89 * 60_000)).toBe(false);
    expect(isRankableNow({ airDate: air }, "EPISODE", show, ms(air) + 90 * 60_000)).toBe(true);
    // A two-hour finale on the same show.
    expect(isRankableNow({ airDate: air, lengthMinutes: 120 }, "EPISODE", show, ms(air) + 90 * 60_000)).toBe(false);
  });

  it("never opens an episode without an air date", () => {
    expect(getEpisodeRankingOpensAt({ airDate: undefined })).toBe(Infinity);
  });
});

describe("ranking edit window", () => {
  const ep = (episodeNumber: number, airDate?: string, isPreSeason = false) =>
    ({ id: `e${episodeNumber}`, episodeNumber, seasonId: "se1", airDate, isPreSeason }) as Episode;
  const season = {
    episodes: [ep(0, undefined, true), ep(1, "2026-01-01T01:00:00.000Z"), ep(3, "2026-01-15T01:00:00.000Z"), ep(2, "2026-01-08T01:00:00.000Z")],
  };

  it("closes when the next real episode airs", () => {
    expect(getRankingEditDeadlineMs({ episodeNumber: 1 }, season)).toBe(Date.parse("2026-01-08T01:00:00.000Z"));
    expect(isRankingEditOpen({ episodeNumber: 1 }, season, Date.parse("2026-01-08T00:59:00.000Z"))).toBe(true);
    expect(isRankingEditOpen({ episodeNumber: 1 }, season, Date.parse("2026-01-08T01:00:00.000Z"))).toBe(false);
  });

  it("treats episode 1 as the pre-season ranking's next episode", () => {
    expect(getRankingEditDeadlineMs({ episodeNumber: 0 }, season)).toBe(Date.parse("2026-01-01T01:00:00.000Z"));
  });

  it("is locked with no later episode scheduled", () => {
    expect(getRankingEditDeadlineMs({ episodeNumber: 3 }, season)).toBeNull();
    expect(isRankingEditOpen({ episodeNumber: 3 }, season, 0)).toBe(false);
    expect(getRankingEditDeadlineMs({ episodeNumber: 2 }, { episodes: [...season.episodes, ep(4)] })).toBe(Date.parse("2026-01-15T01:00:00.000Z"));
  });

  it("is closed once the season has ended", () => {
    const ended = { ...season, endDate: "2026-01-05T00:00:00.000Z" };
    expect(isRankingEditOpen({ episodeNumber: 1 }, ended, Date.parse("2026-01-06T00:00:00.000Z"))).toBe(false);
  });
});
