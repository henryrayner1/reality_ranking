import { PrismaClient } from "@prisma/client";
import { Router } from "express";
import { requireUser } from "../utils/auth.js";
import { getRemainingContestantIds, isPredictionOpen, isTraitorPicksOpen } from "../utils/predictions.js";
import { isPreSeasonOpen } from "../utils/episodeRankability.js";
import { getWinnerGroupTeam } from "../utils/traitorsWinner.js";

export default function predictionsRouter(prisma: PrismaClient) {
  const router = Router();

  // The logged-in user's own predictions for a season. Scoped by token, not a
  // userId query param, so nobody can read other users' picks before an
  // episode airs.
  router.get("/mine", requireUser(), async (req, res) => {
    const { seasonId } = req.query;
    if (!seasonId || typeof seasonId !== "string") {
      return res.status(400).json({ error: "seasonId is required" });
    }
    const predictions = await prisma.prediction.findMany({
      where: { userId: res.locals.userId, episode: { seasonId } },
      select: { id: true, episodeId: true, contestantIds: true, team: true, murderIds: true, updatedAt: true },
    });
    res.json(predictions);
  });

  // Anonymous aggregate for Insights: vote counts per contestant for every
  // episode of the season that has already aired. Episodes still open for
  // predictions are never included, so the crowd's pick can't sway anyone.
  // Ordinary episodes count every pick; the finale counts only each person's
  // predicted winner (contestantIds[0]), or on a Traitors show the team
  // predicted to win (teamVotes).
  router.get("/insights/:seasonId", async (req, res) => {
    const { seasonId } = req.params;
    const season = await prisma.season.findUnique({
      where: { id: seasonId },
      select: {
        startDate: true,
        premiereDate: true,
        episodes: { select: { airDate: true, isPreSeason: true } },
        show: { select: { format: true } },
      },
    });
    const isTraitors = season?.show.format === "TRAITORS";
    // The Traitors' pre-season Traitor picks, once pre-season has closed.
    const includePreSeason = isTraitors && !!season && !isPreSeasonOpen(season);
    const predictions = await prisma.prediction.findMany({
      where: {
        episode: {
          seasonId,
          OR: [
            { isPreSeason: false, airDate: { lte: new Date() } },
            ...(includePreSeason ? [{ isPreSeason: true }] : []),
          ],
        },
      },
      select: {
        contestantIds: true,
        team: true,
        murderIds: true,
        episode: { select: { id: true, episodeNumber: true, isFinale: true, isPreSeason: true, murderCount: true } },
      },
    });

    const byEpisode = new Map<string, {
      episodeId: string;
      episodeNumber: number;
      isFinale: boolean;
      isPreSeason?: boolean;
      predictorCount: number;
      votes: Record<string, number>;
      // Finale only: contestantId -> how many predictions put them at each
      // placement (index 0 = winner, 1 = 2nd, ...).
      placementVotes?: Record<string, number[]>;
      // Traitors finale only: how many predicted each team to win.
      teamVotes?: { FAITHFUL: number; TRAITOR: number };
      // Traitors episodes with murders: how often each contestant was picked
      // to be murdered (their banishment picks are votes minus these).
      murderVotes?: Record<string, number>;
    }>();
    for (const p of predictions) {
      const ep = p.episode;
      let entry = byEpisode.get(ep.id);
      if (!entry) {
        entry = { episodeId: ep.id, episodeNumber: ep.episodeNumber, isFinale: ep.isFinale, predictorCount: 0, votes: {} };
        if (ep.isPreSeason) entry.isPreSeason = true;
        if (ep.isFinale && isTraitors) entry.teamVotes = { FAITHFUL: 0, TRAITOR: 0 };
        else if (ep.isFinale) entry.placementVotes = {};
        else if (isTraitors && !ep.isPreSeason && ep.murderCount > 0) entry.murderVotes = {};
        byEpisode.set(ep.id, entry);
      }
      if (entry.teamVotes) {
        // A placement-order prediction saved before the show was switched to
        // Traitors has no team: leave it out rather than count it as a vote.
        if (!p.team) continue;
        entry.predictorCount += 1;
        entry.teamVotes[p.team] += 1;
        continue;
      }
      entry.predictorCount += 1;
      if (entry.placementVotes) {
        const placementVotes = entry.placementVotes;
        p.contestantIds.forEach((id, index) => {
          const counts = (placementVotes[id] ??= []);
          while (counts.length <= index) counts.push(0);
          counts[index] += 1;
        });
      }
      const counted = ep.isFinale ? p.contestantIds.slice(0, 1) : p.contestantIds;
      for (const id of counted) entry.votes[id] = (entry.votes[id] ?? 0) + 1;
      if (entry.murderVotes) for (const id of p.murderIds) entry.murderVotes[id] = (entry.murderVotes[id] ?? 0) + 1;
    }

    res.json([...byEpisode.values()].sort((a, b) => a.episodeNumber - b.episodeNumber));
  });

  // Create or replace the user's prediction for an upcoming episode.
  router.put("/", requireUser(), async (req, res) => {
    const { episodeId, team } = req.body ?? {};
    // The Traitors: which picks are murder picks (the rest are banishments).
    const murderIds = req.body?.murderIds ?? [];
    if (!Array.isArray(murderIds) || !murderIds.every((id) => typeof id === "string") || new Set(murderIds).size !== murderIds.length) {
      return res.status(400).json({ error: "murderIds must be an array of distinct ids" });
    }
    // A Traitors finale prediction is a team, with no contestants.
    const contestantIds = req.body?.contestantIds ?? (team ? [] : undefined);
    if (!episodeId || typeof episodeId !== "string") {
      return res.status(400).json({ error: "episodeId is required" });
    }
    if (team != null && team !== "FAITHFUL" && team !== "TRAITOR") {
      return res.status(400).json({ error: "team must be FAITHFUL or TRAITOR" });
    }
    if (!Array.isArray(contestantIds) || !contestantIds.every((id) => typeof id === "string")) {
      return res.status(400).json({ error: "contestantIds must be an array of ids" });
    }
    if (team == null && contestantIds.length === 0) {
      return res.status(400).json({ error: "contestantIds must be a non-empty array of ids" });
    }
    if (new Set(contestantIds).size !== contestantIds.length) {
      return res.status(400).json({ error: "contestantIds must not repeat a contestant" });
    }

    const episode = await prisma.episode.findUnique({
      where: { id: episodeId },
      select: {
        airDate: true,
        isPreSeason: true,
        isFinale: true,
        eliminationCount: true,
        murderCount: true,
        episodeNumber: true,
        season: {
          select: {
            endDate: true,
            startDate: true,
            premiereDate: true,
            show: { select: { rankingMode: true, format: true, episodeLengthMinutes: true } },
            contestants: { select: { id: true, team: true, recruitedEpisodeId: true } },
            episodes: {
              select: { id: true, episodeNumber: true, airDate: true, lengthMinutes: true, isPreSeason: true, eliminations: { select: { contestantId: true } } },
            },
          },
        },
      },
    });
    if (!episode) return res.status(404).json({ error: "Episode not found" });

    // The Traitors' pre-season: pick who the Traitors are, exactly as many as
    // the pre-season row's eliminationCount, from the whole roster.
    if ((episode.isPreSeason || episode.isFinale) && murderIds.length > 0) {
      return res.status(400).json({ error: "Only an ordinary Traitors episode has murder picks" });
    }
    if (episode.isPreSeason) {
      if (!isTraitorPicksOpen(episode, episode.season, episode.season.show)) {
        return res.status(403).json({ error: "Pre-season Traitor picks are closed" });
      }
      if (team != null) {
        return res.status(400).json({ error: "Pick contestants, not a team" });
      }
      const rosterIds = new Set(episode.season.contestants.map((c) => c.id));
      if (!contestantIds.every((id: string) => rosterIds.has(id))) {
        return res.status(400).json({ error: "Every pick must be a contestant in this season" });
      }
      if (contestantIds.length !== episode.eliminationCount) {
        return res
          .status(400)
          .json({ error: `Pick exactly ${episode.eliminationCount} Traitor${episode.eliminationCount === 1 ? "" : "s"}` });
      }
      const userId = res.locals.userId as string;
      const prediction = await prisma.prediction.upsert({
        where: { userId_episodeId: { userId, episodeId } },
        create: { userId, episodeId, contestantIds, team: null, murderIds: [] },
        update: { contestantIds, team: null, murderIds: [] },
        select: { id: true, episodeId: true, contestantIds: true, team: true, murderIds: true, updatedAt: true },
      });
      return res.json(prediction);
    }
    if (!isPredictionOpen(episode, episode.season, episode.season.show.rankingMode, Date.now(), episode.season.show.format, episode.season.show)) {
      return res.status(403).json({ error: "Predictions for this episode are closed" });
    }

    // The Traitors' finale is a team pick; every other prediction is contestants.
    const wantsTeam = episode.isFinale && episode.season.show.format === "TRAITORS";
    if (wantsTeam) {
      if (team == null || contestantIds.length > 0) {
        return res.status(400).json({ error: "Pick the team you think will win: FAITHFUL or TRAITOR" });
      }
      const userId = res.locals.userId as string;
      const prediction = await prisma.prediction.upsert({
        where: { userId_episodeId: { userId, episodeId } },
        create: { userId, episodeId, contestantIds: [], team, murderIds: [] },
        update: { contestantIds: [], team, murderIds: [] },
        select: { id: true, episodeId: true, contestantIds: true, team: true, murderIds: true, updatedAt: true },
      });
      return res.json(prediction);
    }
    if (team != null) {
      return res.status(400).json({ error: "Only a Traitors finale prediction picks a team" });
    }

    const remaining = getRemainingContestantIds(
      episode.season.contestants.map((c) => c.id),
      episode.season.episodes.flatMap((e) =>
        e.eliminations.map((el) => ({ contestantId: el.contestantId, episodeNumber: e.episodeNumber }))
      ),
      episode.episodeNumber
    );
    const remainingSet = new Set(remaining);
    if (!contestantIds.every((id: string) => remainingSet.has(id))) {
      return res.status(400).json({ error: "Every pick must be a contestant still in the competition" });
    }
    if (episode.isFinale) {
      if (contestantIds.length !== remaining.length) {
        return res.status(400).json({ error: "A finale prediction must place every remaining contestant" });
      }
    } else if (contestantIds.length !== episode.eliminationCount) {
      return res
        .status(400)
        .json({ error: `Pick exactly ${episode.eliminationCount} contestant${episode.eliminationCount === 1 ? "" : "s"}` });
    }
    // The Traitors: exactly murderCount of the picks are murder picks.
    const murderCount = episode.season.show.format === "TRAITORS" && !episode.isFinale ? episode.murderCount : 0;
    if (murderIds.length !== murderCount || !murderIds.every((id: string) => contestantIds.includes(id))) {
      return res.status(400).json({
        error: murderCount === 0
          ? "This episode has no murder picks"
          : `Pick exactly ${murderCount} contestant${murderCount === 1 ? "" : "s"} to be murdered, out of your picks`,
      });
    }
    // Only Faithfuls can be murdered, judged as of the previous episode (a
    // murder logged on episode N happened at the end of N-1). **Duplicated
    // by hand** from getMurderableIds in src/utils/predictions.ts.
    const murderable = new Set(
      episode.season.contestants
        .filter((c) => getWinnerGroupTeam(c, episode.episodeNumber - 1, episode.season.episodes) !== "TRAITOR")
        .map((c) => c.id)
    );
    if (!murderIds.every((id: string) => murderable.has(id))) {
      return res.status(400).json({ error: "Only a Faithful can be murdered" });
    }

    const userId = res.locals.userId as string;
    const prediction = await prisma.prediction.upsert({
      where: { userId_episodeId: { userId, episodeId } },
      create: { userId, episodeId, contestantIds, team: null, murderIds },
      update: { contestantIds, team: null, murderIds },
      select: { id: true, episodeId: true, contestantIds: true, team: true, murderIds: true, updatedAt: true },
    });
    res.json(prediction);
  });

  return router;
}
