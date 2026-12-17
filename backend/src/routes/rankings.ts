import { PrismaClient, type RankType } from "@prisma/client";
import { Router } from "express";
import { requireAdmin, requireUser } from "../utils/auth.js";
import { isPreSeasonOpen, isRankableNow, isRankingEditOpen, isSeasonEnded } from "../utils/episodeRankability.js";
import { checkWinningTeam, stackTeamOrders } from "../utils/traitorsWinner.js";

// A stored ranking's order with its episode's eliminations applied, so old and
// new submissions average the same way. FAVORITE: anyone who went home that
// episode but isn't in the ranking is ranked last. WINNER: anyone who went
// home that episode is always ranked last. leavingIds is A-Z. Stored rows are
// never rewritten. Duplicated by hand from normalizeRankedIds in
// src/utils/util.ts; keep the two in sync.
const normalizeRankedIds = (contestantIds: string[], type: RankType, leavingIds: string[]) => {
  if (leavingIds.length === 0) return contestantIds;
  if (type === "FAVORITE") return [...contestantIds, ...leavingIds.filter((id) => !contestantIds.includes(id))];
  return [...contestantIds.filter((id) => !leavingIds.includes(id)), ...leavingIds];
};

// 1-based positions after normalizeRankedIds: anyone the rule put last ties
// at last place (so a double elimination's leavers don't rank one above the
// other). Duplicated by hand from getRankedPositions in src/utils/util.ts.
const getRankedPositions = (contestantIds: string[], type: RankType, leavingIds: string[]) => {
  const ranked = normalizeRankedIds(contestantIds, type, leavingIds);
  const forcedLast = new Set(type === "FAVORITE" ? leavingIds.filter((id) => !contestantIds.includes(id)) : leavingIds);
  return ranked.map((contestantId, index) => ({
    contestantId,
    position: forcedLast.has(contestantId) ? ranked.length : index + 1,
  }));
};

// The Traitors: nobody knows the teams before the season starts, so there's
// no pre-season Winner ranking (Favorite is still allowed).
const TRAITORS_PRE_SEASON_WINNER_ERROR = "Winner rankings open once the season starts, when the Traitors are revealed";
const isTraitorsPreSeasonWinner = (
  episode: { isPreSeason: boolean; season: { show: { format: string } } },
  type: string
) => episode.isPreSeason && type === "WINNER" && episode.season.show.format === "TRAITORS";

// The season fields checkWinningTeam needs, for every ranking route's select.
const winnerTeamSeasonSelect = {
  contestants: { select: { id: true, team: true, recruitedEpisodeId: true } },
  episodes: { select: { id: true, episodeNumber: true, airDate: true, isPreSeason: true, eliminations: { select: { contestantId: true } } } },
} as const;

// The winningTeam to store for one submitted ranking, or an error. Only a
// Traitors show's (non-pre-season) Winner ranking takes one.
const resolveWinningTeam = (
  row: { type: string; contestantIds: string[]; winningTeam?: unknown },
  episode: {
    isPreSeason: boolean;
    episodeNumber: number;
    season: Parameters<typeof checkWinningTeam>[3] & { show: { format: string } };
  }
) => {
  const takesTeam = row.type === "WINNER" && !episode.isPreSeason && episode.season.show.format === "TRAITORS";
  if (!takesTeam) {
    return row.winningTeam == null ? { winningTeam: null } : { error: "Only a Traitors show's Winner ranking picks a winning team" };
  }
  return checkWinningTeam(row.contestantIds, row.winningTeam, episode.episodeNumber, episode.season);
};

export default function rankingsRouter(prisma: PrismaClient) {
  const router = Router();

  // Once a user has submitted a ranking of a given type for an episode, they
  // can't go back and first-submit an earlier episode of that season with the
  // same type (the ranking page shows those as locked too). Only rankings
  // already saved count, so submitting several episodes in one batch is fine.
  const hasLaterRanking = async (row: { userId: string; type: RankType; seasonId: string; episodeNumber: number }) =>
    !!(await prisma.ranking.findFirst({
      where: {
        userId: row.userId,
        type: row.type,
        episode: { seasonId: row.seasonId, episodeNumber: { gt: row.episodeNumber } },
      },
      select: { id: true },
    }));
  const LATER_RANKING_ERROR = "You've already ranked a later episode, so earlier episodes are locked";

  // Example route to get all rankings
  router.get("/", async (req, res) => {
    const rankings = await prisma.ranking.findMany();
    res.json(rankings);
  });

  // Aggregate insights: average rank position per contestant per episode (and
  // overall), computed across every user's submissions for a season+type.
  //
  // NOTE: Ranking has no @@unique([userId, episodeId, type]) constraint, so
  // nothing in the DB stops a user from submitting more than once for the
  // same episode+type. This query does not dedupe by user — it averages every
  // matching Ranking regardless of how many Rankings a user has for a
  // given episode+type. The app's own UI (checkPastRankings in
  // RankingComponent2.tsx) already prevents this in the normal flow, so a
  // duplicate would only occur via an out-of-band write; not worth a
  // migration for this feature.
  router.get("/insights/:seasonId", async (req, res) => {
    const { seasonId } = req.params;
    const type = ((req.query.type as string) ?? "FAVORITE").toUpperCase();
    if (type !== "FAVORITE" && type !== "WINNER") {
      return res.status(400).json({ error: "type must be FAVORITE or WINNER" });
    }

    const rankings = await prisma.ranking.findMany({
      where: {
        type: type as RankType,
        episode: { seasonId },
      },
      select: {
        contestantIds: true,
        episodeId: true,
        winningTeam: true,
        episode: { select: { episodeNumber: true } },
      },
    });

    const contestants = await prisma.contestant.findMany({
      where: { seasonId },
      select: { id: true },
    });

    // episodeNumber -> contestants who went home in it, A-Z. Deduped to each
    // contestant's earliest elimination, like the frontend's getEliminationOrder.
    const eliminationRows = await prisma.elimination.findMany({
      where: { episode: { seasonId } },
      select: { contestantId: true, contestant: { select: { name: true } }, episode: { select: { episodeNumber: true } } },
    });
    const earliest = new Map<string, { name: string; episodeNumber: number }>();
    for (const e of eliminationRows) {
      const prev = earliest.get(e.contestantId);
      if (!prev || e.episode.episodeNumber < prev.episodeNumber) {
        earliest.set(e.contestantId, { name: e.contestant?.name ?? "", episodeNumber: e.episode.episodeNumber });
      }
    }
    const leavingByEpisode = new Map<number, string[]>();
    [...earliest.entries()]
      .sort(([, a], [, b]) => a.name.localeCompare(b.name))
      .forEach(([contestantId, { episodeNumber }]) => {
        leavingByEpisode.set(episodeNumber, [...(leavingByEpisode.get(episodeNumber) ?? []), contestantId]);
      });

    const episodeBuckets = new Map<
      string,
      { episodeNumber: number; sums: Map<string, number>; counts: Map<string, number>; teamVotes: { FAITHFUL: number; TRAITOR: number } | null }
    >();

    for (const r of rankings) {
      const episodeId = r.episodeId;
      const episodeNumber = r.episode.episodeNumber;
      if (!episodeBuckets.has(episodeId)) {
        episodeBuckets.set(episodeId, { episodeNumber, sums: new Map(), counts: new Map(), teamVotes: null });
      }
      const bucket = episodeBuckets.get(episodeId)!;
      // The Traitors' Winner rankings: how many picked each team to win.
      if (r.winningTeam) {
        bucket.teamVotes ??= { FAITHFUL: 0, TRAITOR: 0 };
        bucket.teamVotes[r.winningTeam] += 1;
      }
      getRankedPositions(r.contestantIds, type as RankType, leavingByEpisode.get(episodeNumber) ?? []).forEach(({ contestantId, position }) => {
        bucket.sums.set(contestantId, (bucket.sums.get(contestantId) ?? 0) + position);
        bucket.counts.set(contestantId, (bucket.counts.get(contestantId) ?? 0) + 1);
      });
    }

    // Gap days (Episode.isBackfilled) never have a submitted Ranking — ranking
    // creation rejects them server-side — so they'd otherwise be invisible
    // here. Merge them in with empty averages, flagged, so the frontend can
    // render them as locked columns instead of just skipping the day number.
    const backfilledEpisodes = await prisma.episode.findMany({
      where: { seasonId, isBackfilled: true },
      select: { id: true, episodeNumber: true },
    });

    const episodes = [
      ...[...episodeBuckets.entries()].map(([episodeId, bucket]) => ({
        episodeId,
        episodeNumber: bucket.episodeNumber,
        isBackfilled: false,
        contestantAverages: [...bucket.sums.entries()].map(([contestantId, sum]) => ({
          contestantId,
          averagePosition: sum / bucket.counts.get(contestantId)!,
        })),
        ...(bucket.teamVotes ? { teamVotes: bucket.teamVotes } : {}),
      })),
      ...backfilledEpisodes.map((e) => ({
        episodeId: e.id,
        episodeNumber: e.episodeNumber,
        isBackfilled: true,
        contestantAverages: [] as { contestantId: string; averagePosition: number }[],
      })),
    ].sort((a, b) => a.episodeNumber - b.episodeNumber);

    // Overall = mean of each contestant's per-episode averages (mean-of-means),
    // so every episode counts equally regardless of how many users submitted.
    const perContestantEpisodeAverages = new Map<string, number[]>();
    for (const episode of episodes) {
      for (const ca of episode.contestantAverages) {
        if (!perContestantEpisodeAverages.has(ca.contestantId)) {
          perContestantEpisodeAverages.set(ca.contestantId, []);
        }
        perContestantEpisodeAverages.get(ca.contestantId)!.push(ca.averagePosition);
      }
    }

    const overall = contestants.map((c) => {
      const vals = perContestantEpisodeAverages.get(c.id);
      return {
        contestantId: c.id,
        overallAveragePosition:
          vals && vals.length > 0 ? vals.reduce((a, b) => a + b, 0) / vals.length : null,
      };
    });

    res.json({ seasonId, type, episodes, overall });
  });

  // The logged-in user's own rankings. Scoped by token, like
  // /api/predictions/mine: it used to be /userRankings?userId=, which (with
  // the public /api/users/lookup?email=) let anyone read anyone's rankings.
  router.get("/mine", requireUser(), async (_req, res) => {
    const rankings = await prisma.ranking.findMany({
      where: { userId: res.locals.userId },
      include: {episode: true},
      orderBy: {
          episode: {
              episodeNumber: 'asc'
          }
      }
    });
    res.json(rankings);
  });

  router.post("/create", requireUser(), async (req, res) => {
    const randomId = Math.random().toString(36).slice(2, 8).toLowerCase();
    const body = req.body;
    if (!body.userId || typeof body.userId !== "string") {
      return res
        .status(400)
        .json({ error: "userId is required and must be a string" });
    }
    if (body.userId !== res.locals.userId) {
      return res.status(403).json({ error: "You can only submit rankings for your own account" });
    }
    if (!body.episodeId || typeof body.episodeId !== "string") {
      return res
        .status(400)
        .json({ error: "episodeId is required and must be a string" });
    }
    if (
      !body.rankings ||
      !Array.isArray(body.rankings) ||
      body.rankings.length === 0
    ) {
      return res
        .status(400)
        .json({ error: "rankings is required and must be a non-empty array" });
    }

    const episode = await prisma.episode.findUnique({
      where: { id: body.episodeId },
      select: { airDate: true, lengthMinutes: true, dayKey: true, isBackfilled: true, isPreSeason: true, episodeNumber: true, seasonId: true, season: { select: { endDate: true, startDate: true, premiereDate: true, ...winnerTeamSeasonSelect, show: { select: { rankingMode: true, format: true, episodeLengthMinutes: true } } } } },
    });
    if (!episode) {
      return res.status(404).json({ error: "Episode not found" });
    }
    if (episode.isPreSeason) {
      if (!isPreSeasonOpen(episode.season)) {
        return res.status(403).json({ error: "Pre-season ranking isn't open — it opens at the season's start date and locks once the first episode airs" });
      }
    } else if (!isRankableNow(episode, episode.season.show.rankingMode, episode.season.show)) {
      return res.status(403).json({ error: "Ranking is not yet open for this episode" });
    }
    if (episode.isBackfilled) {
      return res.status(403).json({ error: "This day was auto-filled to keep the timeline continuous and can't be ranked" });
    }
    if (isTraitorsPreSeasonWinner(episode, body.type)) {
      return res.status(403).json({ error: TRAITORS_PRE_SEASON_WINNER_ERROR });
    }
    if (isSeasonEnded(episode.season)) {
      return res.status(403).json({ error: "This season has ended — rankings are closed" });
    }
    if (await hasLaterRanking({ userId: body.userId, type: body.type, seasonId: episode.seasonId, episodeNumber: episode.episodeNumber })) {
      return res.status(403).json({ error: LATER_RANKING_ERROR });
    }

    const contestantIds = [...new Set(body.rankings as string[])];
    const team = resolveWinningTeam({ type: body.type, contestantIds, winningTeam: body.winningTeam }, episode);
    if ("error" in team) return res.status(400).json({ error: team.error });

    try {
      const ranking = await prisma.ranking.create({
        data: {
          id: randomId,
          userId: body.userId,
          episodeId: body.episodeId,
          type: body.type,
          contestantIds,
          winningTeam: team.winningTeam,
        },
      });
      res.json(ranking);
    } catch (error) {
      res.status(500).json({ error: "Failed to create ranking" });
    }
  });

  router.post("/createMany", requireUser(), async (req, res) => {
    const body = req.body;
    if (
      !body.rankingsList ||
      !Array.isArray(body.rankingsList) ||
      body.rankingsList.length === 0
    ) {
      return res.status(400).json({
        error: "rankingsList is required and must be a non-empty array",
      });
    }

    let rankingRows: { id: string; userId: string; episodeId: string; type: RankType; contestantIds: string[]; winningTeam?: unknown; teamOrders?: unknown }[];
    try {
      rankingRows = body.rankingsList.map((ranking: any) => {
        if (
          !ranking.userId ||
          typeof ranking.userId !== "string" ||
          !ranking.episodeId ||
          typeof ranking.episodeId !== "string" ||
          // The Traitors' Winner ranking may send teamOrders instead.
          (ranking.teamOrders == null &&
            (!ranking.rankings || !Array.isArray(ranking.rankings) || ranking.rankings.length === 0))
        ) {
          throw new Error(
            "Each ranking must have userId (string), episodeId (string), and rankings (non-empty array)"
          );
        }
        return {
          id: Math.random().toString(36).slice(2, 8).toLowerCase(),
          userId: ranking.userId,
          episodeId: ranking.episodeId,
          type: ranking.type as RankType,
          contestantIds: ranking.teamOrders == null ? [...new Set(ranking.rankings as string[])] : [],
          winningTeam: ranking.winningTeam,
          teamOrders: ranking.teamOrders,
        };
      });
    } catch (error) {
      return res.status(400).json({ error: (error as Error).message });
    }
    if (rankingRows.some((r) => r.userId !== res.locals.userId)) {
      return res.status(403).json({ error: "You can only submit rankings for your own account" });
    }

    const episodeIds = [...new Set(rankingRows.map((r) => r.episodeId))];
    const episodes = await prisma.episode.findMany({
      where: { id: { in: episodeIds } },
      select: { id: true, airDate: true, lengthMinutes: true, dayKey: true, isBackfilled: true, isPreSeason: true, episodeNumber: true, seasonId: true, season: { select: { endDate: true, startDate: true, premiereDate: true, ...winnerTeamSeasonSelect, show: { select: { rankingMode: true, format: true, episodeLengthMinutes: true } } } } },
    });
    const episodeById = new Map(episodes.map((e) => [e.id, e]));
    const notRankable = rankingRows.some((r) => {
      const episode = episodeById.get(r.episodeId);
      if (!episode || episode.isBackfilled) return true;
      return episode.isPreSeason
        ? !isPreSeasonOpen(episode.season)
        : !isRankableNow(episode, episode.season.show.rankingMode, episode.season.show);
    });
    if (notRankable) {
      return res.status(403).json({ error: "One or more episodes are not yet open for ranking" });
    }
    if (rankingRows.some((r) => isTraitorsPreSeasonWinner(episodeById.get(r.episodeId)!, r.type))) {
      return res.status(403).json({ error: TRAITORS_PRE_SEASON_WINNER_ERROR });
    }
    if (episodes.some((e) => isSeasonEnded(e.season))) {
      return res.status(403).json({ error: "This season has ended — rankings are closed" });
    }
    const laterRankingChecks = await Promise.all(rankingRows.map((r) => {
      const episode = episodeById.get(r.episodeId)!;
      return hasLaterRanking({ userId: r.userId, type: r.type, seasonId: episode.seasonId, episodeNumber: episode.episodeNumber });
    }));
    if (laterRankingChecks.some(Boolean)) {
      return res.status(403).json({ error: LATER_RANKING_ERROR });
    }

    const data = [];
    for (const { teamOrders, ...r } of rankingRows) {
      const episode = episodeById.get(r.episodeId)!;
      if (teamOrders != null) {
        if (r.type !== "WINNER" || episode.isPreSeason || episode.season.show.format !== "TRAITORS") {
          return res.status(400).json({ error: "Only a Traitors show's Winner ranking is sent by team" });
        }
        const stacked = stackTeamOrders(teamOrders, r.winningTeam, episode.episodeNumber, episode.season);
        if ("error" in stacked) return res.status(400).json({ error: stacked.error });
        r.contestantIds = stacked.contestantIds;
      }
      const team = resolveWinningTeam(r, episode);
      if ("error" in team) return res.status(400).json({ error: team.error });
      data.push({ ...r, winningTeam: team.winningTeam });
    }

    // A row for an episode the user already ranked with that type replaces
    // their ranking: the Ranking page's "Edit Episode N ranking", allowed only
    // until the next episode airs (isRankingEditOpen).
    const existing = await prisma.ranking.findMany({
      where: { userId: res.locals.userId, OR: data.map((r) => ({ episodeId: r.episodeId, type: r.type })) },
      select: { episodeId: true, type: true },
    });
    const isExisting = (r: { episodeId: string; type: RankType }) =>
      existing.some((e) => e.episodeId === r.episodeId && e.type === r.type);
    const edits = data.filter(isExisting);
    if (edits.some((r) => { const episode = episodeById.get(r.episodeId)!; return !isRankingEditOpen(episode, episode.season); })) {
      return res.status(403).json({ error: "Editing closed once the next episode airs" });
    }

    try {
      const [createdRankings] = await prisma.$transaction([
        prisma.ranking.createMany({ data: data.filter((r) => !isExisting(r)), skipDuplicates: true }),
        ...edits.map((r) => prisma.ranking.updateMany({
          where: { userId: r.userId, episodeId: r.episodeId, type: r.type },
          data: { contestantIds: r.contestantIds, winningTeam: r.winningTeam },
        })),
      ]);
      res.json({ count: createdRankings.count + edits.length });
    } catch (error) {
      res.status(500).json({ error: "Failed to create rankings" });
    }
  });

  router.get("/fetchRanking", async (req, res) => {
    const { rankingId } = req.body.rankingId;
    if (!rankingId || typeof rankingId !== "string") {
      return res.status(400).json({ error: "rankingId is required" });
    }
    const ranking = await prisma.ranking.findUnique({
      where: { id: rankingId },
    });
    if (!ranking) {
      return res.status(404).json({ error: "Ranking not found" });
    }
    res.json(ranking);
  });

  // Admin-only: replace a submitted ranking's order (the Ranking page's
  // "edit" on a past column). Bypasses every ranking-window/lock check on
  // purpose; it's for fixing up existing rankings, e.g. adding the contestant
  // who went home that episode to an old Favorite ranking. Every id must be on
  // that season's roster, with no repeats. (Users edit their own latest
  // ranking by resubmitting it through createMany instead.)
  router.patch("/:id", requireAdmin(prisma), async (req, res) => {
    const { id } = req.params;
    const { winningTeam, teamOrders } = req.body ?? {};
    let { contestantIds } = req.body ?? {};
    // The Traitors' Winner ranking may be sent as teamOrders instead, stacked
    // below once the ranking's episode is known (stackTeamOrders checks it).
    if (teamOrders == null) {
      if (
        !Array.isArray(contestantIds) ||
        contestantIds.length === 0 ||
        !contestantIds.every((c) => typeof c === "string")
      ) {
        return res.status(400).json({ error: "contestantIds must be a non-empty array of ids" });
      }
      if (new Set(contestantIds).size !== contestantIds.length) {
        return res.status(400).json({ error: "contestantIds must not repeat a contestant" });
      }
    }
    const ranking = await prisma.ranking.findUnique({
      where: { id },
      select: {
        type: true,
        winningTeam: true,
        episode: {
          select: {
            isPreSeason: true,
            episodeNumber: true,
            season: {
              select: { ...winnerTeamSeasonSelect, show: { select: { format: true } } },
            },
          },
        },
      },
    });
    if (!ranking) return res.status(404).json({ error: "Ranking not found" });
    if (teamOrders != null) {
      if (ranking.type !== "WINNER" || ranking.episode.isPreSeason || ranking.episode.season.show.format !== "TRAITORS") {
        return res.status(400).json({ error: "Only a Traitors show's Winner ranking is sent by team" });
      }
      const stacked = stackTeamOrders(
        teamOrders,
        winningTeam === undefined ? ranking.winningTeam : winningTeam,
        ranking.episode.episodeNumber,
        ranking.episode.season
      );
      if ("error" in stacked) return res.status(400).json({ error: stacked.error });
      contestantIds = stacked.contestantIds;
    }
    const roster = new Set(ranking.episode.season.contestants.map((c) => c.id));
    if (!contestantIds.every((c: string) => roster.has(c))) {
      return res.status(400).json({ error: "Every contestant must be on this season's roster" });
    }
    // Keeps the stored team pick unless the body changes it.
    const team = resolveWinningTeam(
      { type: ranking.type, contestantIds, winningTeam: winningTeam === undefined ? ranking.winningTeam : winningTeam },
      ranking.episode
    );
    if ("error" in team) return res.status(400).json({ error: team.error });
    const updated = await prisma.ranking.update({ where: { id }, data: { contestantIds, winningTeam: team.winningTeam } });
    res.json(updated);
  });

  router.delete("/delete/:id", requireAdmin(prisma), async (req, res) => {
    const { id } = req.params;
    try {
      const deletedRanking = await prisma.ranking.delete({
        where: { id },
      });
      res.json(deletedRanking);
    } catch (error) {
      res.status(404).json({ error: "Ranking not found" });
    }
  });

  return router;
}
