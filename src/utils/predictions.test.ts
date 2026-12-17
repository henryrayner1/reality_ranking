import {
  formatNameList,
  getHistoryEpisodes,
  getOriginalTraitorIds,
  getMurderableIds,
  isTraitorPicksOpen,
  getTeamShares,
  getWinningTeam,
  getPredictedPlacementFor,
  getPredictionRanksFor,
  getFinaleStandings,
  getPredictionStandings,
  getAiredEpisodes,
  getNextPredictableEpisode,
  getUpcomingPredictionOpening,
  getRemainingContestantIds,
  isPredictionOpen,
  isPlacementMatch,
} from "./predictions";
import type { Contestant, Episode, Season } from "./Constants";

const NOW = new Date("2026-11-12T12:00:00Z").getTime();
const future = new Date(NOW + 60 * 60 * 1000).toISOString();
const past = new Date(NOW - 60 * 60 * 1000).toISOString();

describe("isPredictionOpen", () => {
  const season = { endDate: null };

  it("is open before air time and closed from air time on", () => {
    expect(isPredictionOpen({ airDate: future }, season, "EPISODE", NOW)).toBe(true);
    expect(isPredictionOpen({ airDate: past }, season, "EPISODE", NOW)).toBe(false);
    expect(isPredictionOpen({ airDate: new Date(NOW).toISOString() }, season, "EPISODE", NOW)).toBe(false);
  });

  it("is closed for DAILY shows, pre-season rows and unscheduled episodes", () => {
    expect(isPredictionOpen({ airDate: future }, season, "DAILY", NOW)).toBe(false);
    expect(isPredictionOpen({ airDate: future, isPreSeason: true }, season, "EPISODE", NOW)).toBe(false);
    expect(isPredictionOpen({ airDate: undefined }, season, "EPISODE", NOW)).toBe(false);
  });

  it("is closed for a no-elimination episode unless it's the finale", () => {
    expect(isPredictionOpen({ airDate: future, eliminationCount: 0 }, season, "EPISODE", NOW)).toBe(false);
    expect(isPredictionOpen({ airDate: future, eliminationCount: 0, isFinale: true }, season, "EPISODE", NOW)).toBe(true);
  });

  it("is closed once the season has ended", () => {
    expect(isPredictionOpen({ airDate: future }, { endDate: past }, "EPISODE", NOW)).toBe(false);
  });
});

describe("getRemainingContestantIds", () => {
  it("drops contestants eliminated in earlier episodes only", () => {
    const elims = [
      { contestantId: "a", episodeNumber: 1 },
      { contestantId: "b", episodeNumber: 2 },
    ];
    expect(getRemainingContestantIds(["a", "b", "c"], elims, 2)).toEqual(["b", "c"]);
    expect(getRemainingContestantIds(["a", "b", "c"], elims, 3)).toEqual(["c"]);
  });
});

describe("next and aired episodes", () => {
  const season = {
    id: "se1",
    showId: "s1",
    seasonNumber: 1,
    contestants: [],
    episodes: [
      { id: "pre", episodeNumber: 0, seasonId: "se1", isPreSeason: true },
      { id: "e1", episodeNumber: 1, seasonId: "se1", airDate: past },
      { id: "e2", episodeNumber: 2, seasonId: "se1", airDate: future, eliminationCount: 0 },
      { id: "e3", episodeNumber: 3, seasonId: "se1", airDate: new Date(NOW + 7 * 86400000).toISOString() },
    ],
  } as Season;

  it("skips no-elimination episodes when finding the next one", () => {
    // Episode 3 opens once episode 2 (no elimination, so not predictable
    // itself) has finished: an hour after it starts.
    const e2End = new Date(future).getTime() + 60 * 60 * 1000;
    expect(getNextPredictableEpisode(season, "EPISODE", NOW)).toBeNull();
    expect(getNextPredictableEpisode(season, "EPISODE", e2End)?.id).toBe("e3");
  });

  it("lists aired real episodes newest first", () => {
    expect(getAiredEpisodes(season, NOW).map((e) => e.id)).toEqual(["e1"]);
  });
});

describe("formatNameList", () => {
  it("joins names in plain English", () => {
    expect(formatNameList(["A"])).toBe("A");
    expect(formatNameList(["A", "B"])).toBe("A and B");
    expect(formatNameList(["A", "B", "C"])).toBe("A, B and C");
  });
});

describe("getPredictionStandings", () => {
  const roster = [
    { id: "a", name: "Ann" },
    { id: "b", name: "Bea" },
    { id: "c", name: "Cal" },
    { id: "d", name: "Dee" },
    { id: "e", name: "Eve" },
  ];

  it("ranks by votes, shares percent of predictors, and puts everyone tied for last at the bottom rank", () => {
    const s = getPredictionStandings({ predictorCount: 10, votes: { b: 6, a: 3, c: 1 } }, roster);
    expect(s.map((x) => [x.contestantId, x.rank, x.percent])).toEqual([
      ["b", 1, 0.6],
      ["a", 2, 0.3],
      ["c", 3, 0.1],
      ["d", 5, 0],
      ["e", 5, 0],
    ]);
  });

  it("uses competition ranking for ties above last place", () => {
    const s = getPredictionStandings({ predictorCount: 4, votes: { a: 2, b: 2, c: 1 } }, roster);
    expect(s.map((x) => x.rank)).toEqual([1, 1, 3, 5, 5]);
  });

  it("lets percentages pass 100% in total when each person picks several", () => {
    const s = getPredictionStandings({ predictorCount: 2, votes: { a: 2, b: 2 } }, roster.slice(0, 3));
    expect(s.map((x) => x.percent)).toEqual([1, 1, 0]);
  });

  it("treats an all-way tie as tied for first, not last", () => {
    const s = getPredictionStandings({ predictorCount: 3, votes: { a: 1, b: 1, c: 1 } }, roster.slice(0, 3));
    expect(s.map((x) => x.rank)).toEqual([1, 1, 1]);
  });
});

describe("getFinaleStandings", () => {
  const roster = [{ id: "a", name: "Ann" }, { id: "b", name: "Bea" }, { id: "c", name: "Cal" }, { id: "d", name: "Dee" }];

  it("orders by average predicted placement with per-placement shares", () => {
    // 4 predictions: a a b b winners; d placed 4th by everyone.
    const s = getFinaleStandings(
      { predictorCount: 4, votes: { a: 2, b: 2 }, placementVotes: { a: [2, 1, 1], b: [2, 2], c: [0, 1, 3], d: [0, 0, 0, 4] } },
      roster
    );
    expect(s.map((x) => x.contestantId)).toEqual(["b", "a", "c", "d"]);
    expect(s[0].averagePlacement).toBe(1.5);
    expect(s[1].averagePlacement).toBe(1.75);
    expect(s[1].shares).toEqual([0.5, 0.25, 0.25, 0]);
    expect(s[3].shares).toEqual([0, 0, 0, 1]);
  });

  it("breaks average ties by winner picks, then name, and puts unplaced contestants last", () => {
    const s = getFinaleStandings({ predictorCount: 2, votes: { b: 1 }, placementVotes: { b: [1, 0, 1], c: [0, 2] } }, roster);
    expect(s.map((x) => x.contestantId)).toEqual(["b", "c", "a", "d"]);
    expect(s[2].averagePlacement).toBeNull();
  });

  it("falls back to winner picks when placementVotes is missing", () => {
    const s = getFinaleStandings({ predictorCount: 3, votes: { c: 2, a: 1 } }, roster);
    expect(s.map((x) => x.contestantId)).toEqual(["c", "a", "b", "d"]);
    expect(s[0].shares).toEqual([2 / 3, 0, 0, 0]);
  });
});

describe("getPredictionRanksFor", () => {
  it("ranks a contestant among those still in at each episode", () => {
    const season = {
      id: "se1", showId: "s1", seasonNumber: 1,
      contestants: [
        { id: "a", name: "Ann", seasonId: "se1" },
        { id: "b", name: "Bea", seasonId: "se1" },
        { id: "c", name: "Cal", seasonId: "se1" },
      ],
      episodes: [
        { id: "e1", episodeNumber: 1, seasonId: "se1", eliminations: [{ contestantId: "a" }] },
        { id: "e2", episodeNumber: 2, seasonId: "se1", eliminations: [] },
      ],
    } as unknown as Season;
    const ranks = getPredictionRanksFor("c", season, [
      { episodeId: "e1", episodeNumber: 1, isFinale: false, predictorCount: 2, votes: { a: 2 } },
      { episodeId: "e2", episodeNumber: 2, isFinale: false, predictorCount: 2, votes: { c: 2 } },
    ]);
    // Episode 1: three still in, c tied for last with b -> 3. Episode 2: a gone, c most predicted -> 1.
    expect([...ranks]).toEqual([[1, 3], [2, 1]]);
  });
  it("leaves out the finale, whose rank means predicted to win", () => {
    const season = {
      id: "se1", showId: "s1", seasonNumber: 1,
      contestants: [{ id: "a", name: "Ann", seasonId: "se1" }, { id: "b", name: "Bea", seasonId: "se1" }],
      episodes: [{ id: "e1", episodeNumber: 1, seasonId: "se1", eliminations: [] }],
    } as unknown as Season;
    const ranks = getPredictionRanksFor("a", season, [
      { episodeId: "e1", episodeNumber: 1, isFinale: true, predictorCount: 2, votes: { a: 2 } },
    ]);
    expect(ranks.size).toBe(0);
  });
});

describe("getPredictedPlacementFor", () => {
  const season = {
    id: "se1", showId: "s1", seasonNumber: 1,
    contestants: [
      { id: "a", name: "Ann", seasonId: "se1" },
      { id: "b", name: "Bea", seasonId: "se1" },
      { id: "c", name: "Cal", seasonId: "se1" },
    ],
    episodes: [
      { id: "e1", episodeNumber: 1, seasonId: "se1", eliminations: [{ contestantId: "c" }] },
      { id: "e2", episodeNumber: 2, seasonId: "se1", isFinale: true, eliminations: [] },
    ],
  } as unknown as Season;
  const insights = [
    { episodeId: "e1", episodeNumber: 1, isFinale: false, predictorCount: 2, votes: { c: 2 } },
    // Two finale predictions: a, b and b, a; then a third a, b.
    { episodeId: "e2", episodeNumber: 2, isFinale: true, predictorCount: 3, votes: { a: 2, b: 1 }, placementVotes: { a: [2, 1], b: [1, 2] } },
  ];

  it("gives a finalist's average predicted placement and consensus spot", () => {
    expect(getPredictedPlacementFor("a", season, insights)).toEqual({ episodeNumber: 2, averagePlacement: 4 / 3, position: 1 });
    expect(getPredictedPlacementFor("b", season, insights)).toEqual({ episodeNumber: 2, averagePlacement: 5 / 3, position: 2 });
  });

  it("is null for someone not in the finale, or with no finale predictions", () => {
    expect(getPredictedPlacementFor("c", season, insights)).toBeNull();
    expect(getPredictedPlacementFor("a", season, insights.slice(0, 1))).toBeNull();
  });
});

describe("The Traitors' finale", () => {
  const contestants = [
    { id: "a", name: "Alan", seasonId: "s", team: "FAITHFUL" },
    { id: "t", name: "Tina", seasonId: "s", team: "TRAITOR" },
    { id: "r", name: "Rob", seasonId: "s", team: "TRAITOR", recruitedEpisodeId: "e2" },
    { id: "u", name: "Uma", seasonId: "s" },
  ] as Contestant[];
  const finaleWith = (winners: string[]) =>
    ({ id: "e9", episodeNumber: 9, seasonId: "s", isFinale: true, eliminations: winners.map((id) => ({ contestantId: id, placement: 1 })) }) as unknown as Episode;
  const seasonWith = (finale: Episode) =>
    ({ id: "s", showId: "x", seasonNumber: 1, contestants, episodes: [{ id: "e2", episodeNumber: 2, seasonId: "s" }, finale] }) as Season;

  it("finds the winning team from the placement-1 winners, counting recruits as Traitors", () => {
    const finale = finaleWith(["t", "r"]);
    expect(getWinningTeam(finale, seasonWith(finale))).toBe("TRAITOR");
  });

  it("has no winning team before results, or when the winners' teams are mixed or unknown", () => {
    const none = finaleWith([]);
    expect(getWinningTeam(none, seasonWith(none))).toBeNull();
    const mixed = finaleWith(["a", "t"]);
    expect(getWinningTeam(mixed, seasonWith(mixed))).toBeNull();
    const unknown = finaleWith(["u"]);
    expect(getWinningTeam(unknown, seasonWith(unknown))).toBeNull();
  });

  it("gives each team's share of predictors", () => {
    expect(getTeamShares({ predictorCount: 4, teamVotes: { FAITHFUL: 1, TRAITOR: 3 } })).toEqual({ FAITHFUL: 0.25, TRAITOR: 0.75 });
    expect(getTeamShares({ predictorCount: 0 })).toEqual({ FAITHFUL: 0, TRAITOR: 0 });
  });

  it("has no Predicted finish diamond for a team finale", () => {
    const finale = finaleWith([]);
    const agg = { episodeId: "e9", episodeNumber: 9, isFinale: true, predictorCount: 2, votes: {}, teamVotes: { FAITHFUL: 2, TRAITOR: 0 } };
    expect(getPredictedPlacementFor("a", seasonWith(finale), [agg])).toBeNull();
  });
});

describe("The Traitors' pre-season picks", () => {
  const now = Date.parse("2030-06-01T00:00:00Z");
  const pre = { id: "pre", episodeNumber: 0, seasonId: "s", isPreSeason: true, eliminationCount: 3 } as Episode;
  const ep1 = (airDate: string) => ({ id: "e1", episodeNumber: 1, seasonId: "s", airDate }) as Episode;
  const traitors = { format: "TRAITORS", rankingMode: "EPISODE" };
  const seasonWith = (startDate: string | null, firstAir: string) =>
    ({ id: "s", showId: "x", seasonNumber: 1, contestants: [], startDate, episodes: [pre, ep1(firstAir)] }) as unknown as Season;

  it("is open from the start date until the first episode airs, on Traitors shows only", () => {
    const open = seasonWith("2030-05-01T00:00:00Z", "2030-07-01T00:00:00Z");
    expect(isTraitorPicksOpen(pre, open, traitors, now)).toBe(true);
    expect(isTraitorPicksOpen(pre, open, { format: "STANDARD", rankingMode: "EPISODE" }, now)).toBe(false);
    expect(isTraitorPicksOpen(pre, seasonWith("2030-05-01T00:00:00Z", "2030-05-20T00:00:00Z"), traitors, now)).toBe(false);
    expect(isTraitorPicksOpen(pre, seasonWith("2030-07-01T00:00:00Z", "2030-08-01T00:00:00Z"), traitors, now)).toBe(false);
    expect(isTraitorPicksOpen(pre, seasonWith(null, "2030-07-01T00:00:00Z"), traitors, now)).toBe(false);
  });

  it("lists the closed pre-season picks last in the history, on Traitors shows only", () => {
    const closed = seasonWith("2030-05-01T00:00:00Z", "2030-05-20T00:00:00Z");
    // A Traitors show's first episode never has a prediction, so no row.
    expect(getHistoryEpisodes(closed, traitors, now).map((e) => e.id)).toEqual(["pre"]);
    expect(getHistoryEpisodes(closed, { format: "STANDARD" }, now).map((e) => e.id)).toEqual(["e1"]);
    const open = seasonWith("2030-05-01T00:00:00Z", "2030-07-01T00:00:00Z");
    expect(getHistoryEpisodes(open, traitors, now).map((e) => e.id)).toEqual([]);
  });

  it("finds the original Traitors once any team is set", () => {
    const base = { id: "s", showId: "x", seasonNumber: 1 } as Season;
    expect(getOriginalTraitorIds({ ...base, contestants: [{ id: "a", name: "A", seasonId: "s" }] })).toBeNull();
    const ids = getOriginalTraitorIds({
      ...base,
      contestants: [
        { id: "a", name: "A", seasonId: "s", team: "TRAITOR" },
        { id: "r", name: "R", seasonId: "s", team: "TRAITOR", recruitedEpisodeId: "e3" },
        { id: "f", name: "F", seasonId: "s", team: "FAITHFUL" },
      ],
    });
    expect([...(ids ?? [])]).toEqual(["a"]);
  });
});

describe("The Traitors' episode predictions", () => {
  const now = Date.parse("2030-06-01T00:00:00Z");
  const ep = (id: string, n: number, airDate: string) => ({ id, episodeNumber: n, seasonId: "s", airDate, eliminationCount: 1 }) as Episode;

  it("stay closed until the first episode has aired, so episode 1 is never predictable", () => {
    const before = { id: "s", showId: "x", seasonNumber: 1, contestants: [], episodes: [ep("e1", 1, "2030-06-02T00:00:00Z"), ep("e2", 2, "2030-06-09T00:00:00Z")] } as Season;
    expect(getNextPredictableEpisode(before, "EPISODE", now, "TRAITORS")).toBeNull();
    expect(getNextPredictableEpisode(before, "EPISODE", now)?.id).toBe("e1");
    const after = { ...before, episodes: [ep("e1", 1, "2030-05-30T00:00:00Z"), ep("e2", 2, "2030-06-09T00:00:00Z")] } as Season;
    expect(getNextPredictableEpisode(after, "EPISODE", now, "TRAITORS")?.id).toBe("e2");
  });
});

describe("getMurderableIds", () => {
  const season = { episodes: [{ id: "e3", episodeNumber: 3 }] as Episode[] };
  const contestants = [
    { id: "t", team: "TRAITOR" as const, recruitedEpisodeId: null },
    { id: "f", team: "FAITHFUL" as const, recruitedEpisodeId: null },
    { id: "u", team: null, recruitedEpisodeId: null },
    { id: "r", team: "TRAITOR" as const, recruitedEpisodeId: "e3" },
  ];

  it("leaves out Traitors and counts an unset team as a Faithful", () => {
    expect([...getMurderableIds(contestants, 2, season)].sort()).toEqual(["f", "r", "u"]);
  });

  it("treats a recruit as a Traitor from the episode after their recruitment", () => {
    // Recruited in episode 3: episode 3's murder happened at the end of
    // episode 2, before the recruitment, so they can still be picked...
    expect(getMurderableIds(contestants, 3, season).has("r")).toBe(true);
    // ...but not for episode 4's.
    expect(getMurderableIds(contestants, 4, season).has("r")).toBe(false);
  });
});

describe("predictions open once the previous episode ends", () => {
  const air1 = new Date(NOW - 30 * 60 * 1000).toISOString(); // on air for 30 min
  const air2 = new Date(NOW + 7 * 86400000).toISOString();
  const season = {
    id: "se1",
    showId: "s1",
    seasonNumber: 1,
    contestants: [],
    episodes: [
      { id: "e1", episodeNumber: 1, seasonId: "se1", airDate: air1 },
      { id: "e2", episodeNumber: 2, seasonId: "se1", airDate: air2 },
    ],
  } as Season;

  it("keeps the next episode closed while the current one is on air", () => {
    expect(getNextPredictableEpisode(season, "EPISODE", NOW)).toBeNull();
    // An hour by default: open 30 minutes from now.
    expect(getNextPredictableEpisode(season, "EPISODE", NOW + 30 * 60 * 1000)?.id).toBe("e2");
  });

  it("uses the show's default length and the episode's own", () => {
    expect(getNextPredictableEpisode(season, "EPISODE", NOW + 30 * 60 * 1000, undefined, { episodeLengthMinutes: 90 })).toBeNull();
    expect(getNextPredictableEpisode(season, "EPISODE", NOW + 60 * 60 * 1000, undefined, { episodeLengthMinutes: 90 })?.id).toBe("e2");
    const long = { ...season, episodes: [{ ...season.episodes[0], lengthMinutes: 120 }, season.episodes[1]] } as Season;
    expect(getNextPredictableEpisode(long, "EPISODE", NOW + 60 * 60 * 1000, undefined, { episodeLengthMinutes: 90 })).toBeNull();
  });

  it("says which episode opens next, and when", () => {
    const upcoming = getUpcomingPredictionOpening(season, "EPISODE", NOW);
    expect(upcoming?.episode.id).toBe("e2");
    expect(upcoming?.opensAt).toBe(new Date(air1).getTime() + 60 * 60 * 1000);
    // Once it's open there's nothing to wait for.
    expect(getUpcomingPredictionOpening(season, "EPISODE", NOW + 30 * 60 * 1000)).toBeNull();
  });
});

describe("isPlacementMatch", () => {
  it("needs the exact place without a tie", () => {
    expect(isPlacementMatch(2, 2)).toBe(true);
    expect(isPlacementMatch(3, 2)).toBe(false);
  });

  it("accepts every place a tie spans", () => {
    expect(isPlacementMatch(2, 2, 2)).toBe(true);
    expect(isPlacementMatch(3, 2, 2)).toBe(true);
    expect(isPlacementMatch(4, 2, 2)).toBe(false);
    expect(isPlacementMatch(1, 2, 2)).toBe(false);
  });
});
