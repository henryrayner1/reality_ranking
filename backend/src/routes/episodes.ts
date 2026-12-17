import { PrismaClient } from "@prisma/client";
import { Router } from "express";
import { requireAdmin } from "../utils/auth.js";
import { ensureTodaysDailyEpisode } from "../utils/dailyEpisode.js";
import { isSeasonEnded } from "../utils/episodeRankability.js";

export default function episodesRouter(prisma: PrismaClient) {
  const router = Router();

  // Example route to get all episodes
  router.get("/", async (req, res) => {
    const episodes = await prisma.episode.findMany({
      include: {
        eliminations: true
      },
    });
    res.json(episodes);
  });

  router.get("/byShow/:showId", async (req, res) => {
    const { showId } = req.params;

    const show = await prisma.show.findUnique({
      where: { id: showId },
      select: { rankingMode: true, currentSeason: { select: { id: true, premiereDate: true, endDate: true } } },
    });
    if (show?.rankingMode === "DAILY" && show.currentSeason) {
      await ensureTodaysDailyEpisode(prisma, show.currentSeason);
    }

    const episodes = await prisma.episode.findMany({
      where: {
        season: {
          showId: showId
        }
      },
      include: {
        eliminations: true
      },
      orderBy: {
        episodeNumber: 'asc'
      }
    });
    res.json(episodes);
  });

  router.post("/create", requireAdmin(prisma), async (req, res) => {
    const randomId = Math.random().toString(36).slice(2, 8).toLowerCase();
    const body = req.body;
    const season = await prisma.season.findUnique({ where: { id: body.seasonId }, select: { endDate: true, show: { select: { format: true } } } });
    if (!season) {
      return res.status(404).json({ error: "Season not found" });
    }
    // No episodes once a season has ended, or airing after its end.
    if (season.endDate) {
      if (isSeasonEnded(season)) {
        return res.status(400).json({ error: "This season has ended — no new episodes can be added" });
      }
      if (body.airDate && new Date(body.airDate).getTime() > season.endDate.getTime()) {
        return res.status(400).json({ error: "Episode air date is after the season's end date" });
      }
    }
    // Only for an episode longer or shorter than the show's default;
    // omitted, it follows the default.
    const lengthMinutes = body.lengthMinutes ?? null;
    if (lengthMinutes !== null && !(Number.isInteger(lengthMinutes) && lengthMinutes >= 1 && lengthMinutes <= 600)) {
      return res.status(400).json({ error: "lengthMinutes must be a whole number of minutes from 1 to 600" });
    }
    // The pre-season row (episodeNumber 0) isn't a real episode.
    const count = await prisma.episode.count({
      where: {
        seasonId: body.seasonId,
        isPreSeason: false
      }
    });
    const episode = await prisma.episode.create({
      data: {
        id: randomId,
        seasonId: body.seasonId,
        airDate: body.airDate,
        episodeNumber: count + 1,
        lengthMinutes,
        // The Traitors: a normal episode reveals one murder and has one
        // banishment.
        ...(season.show.format === "TRAITORS" ? { eliminationCount: 2, murderCount: 1 } : {}),
      },
    });
    res.json(episode);
  });

  // Marks (or unmarks) an episode as its season's finale. A season has at
  // most one finale, so marking one clears the flag from the others. The
  // season ends when its finale airs: marking sets Season.endDate to the
  // finale's airDate, and unmarking the finale clears it again (so an admin
  // fixing a wrong mark doesn't leave the season closed).
  router.patch("/:id/finale", requireAdmin(prisma), async (req, res) => {
    const { id } = req.params;
    if (typeof req.body.isFinale !== "boolean") {
      return res.status(400).json({ error: "isFinale must be true or false" });
    }
    const episode = await prisma.episode.findUnique({ where: { id }, select: { seasonId: true, isPreSeason: true, isFinale: true, airDate: true } });
    if (!episode) return res.status(404).json({ error: "Episode not found" });
    if (episode.isPreSeason) return res.status(400).json({ error: "The pre-season can't be the finale" });
    const updated = await prisma.$transaction(async (tx) => {
      if (req.body.isFinale) {
        await tx.episode.updateMany({ where: { seasonId: episode.seasonId, isFinale: true, NOT: { id } }, data: { isFinale: false } });
        if (episode.airDate) {
          await tx.season.update({ where: { id: episode.seasonId }, data: { endDate: episode.airDate } });
        }
      } else if (episode.isFinale) {
        await tx.season.update({ where: { id: episode.seasonId }, data: { endDate: null } });
      }
      return tx.episode.update({ where: { id }, data: { isFinale: req.body.isFinale } });
    });
    res.json(updated);
  });

  // Sets how many contestants leave in an episode (0 = no elimination), which
  // is how many picks a prediction for it must have. On a Traitors show's
  // pre-season row it's instead how many Traitors users pick pre-season.
  router.patch("/:id/eliminationCount", requireAdmin(prisma), async (req, res) => {
    const { id } = req.params;
    // The Traitors' episodes send { murderCount, banishCount } instead.
    const split = req.body.murderCount !== undefined || req.body.banishCount !== undefined;
    const murderCount = split ? req.body.murderCount : 0;
    const count = split ? req.body.murderCount + req.body.banishCount : req.body.eliminationCount;
    if (split && (![req.body.murderCount, req.body.banishCount].every((n) => Number.isInteger(n) && n >= 0 && n <= 10))) {
      return res.status(400).json({ error: "murderCount and banishCount must be whole numbers from 0 to 10" });
    }
    if (!Number.isInteger(count) || count < 0 || count > 20) {
      return res.status(400).json({ error: "eliminationCount must be a whole number from 0 to 20" });
    }
    const episode = await prisma.episode.findUnique({
      where: { id },
      select: { isPreSeason: true, season: { select: { show: { select: { format: true } } } } },
    });
    if (!episode) return res.status(404).json({ error: "Episode not found" });
    if (episode.isPreSeason) {
      if (episode.season.show.format !== "TRAITORS") return res.status(400).json({ error: "The pre-season has no eliminations" });
      if (split) return res.status(400).json({ error: "The pre-season has no murders or banishments" });
      if (count < 1) return res.status(400).json({ error: "Users must pick at least 1 Traitor" });
    } else if (split && episode.season.show.format !== "TRAITORS") {
      return res.status(400).json({ error: "Only a Traitors show has murders and banishments" });
    }
    // A plain eliminationCount keeps the murder count, capped at the new total.
    const updated = await prisma.episode.update({
      where: { id },
      data: split ? { eliminationCount: count, murderCount } : { eliminationCount: count },
    });
    if (!split && updated.murderCount > count) {
      return res.json(await prisma.episode.update({ where: { id }, data: { murderCount: count } }));
    }
    res.json(updated);
  });

  // Edits an episode's air time and/or length. Only fields present in the
  // body change; lengthMinutes: null goes back to the show's default.
  router.patch("/:id", requireAdmin(prisma), async (req, res) => {
    const { id } = req.params;
    const { airDate, lengthMinutes } = req.body ?? {};
    if (airDate === undefined && lengthMinutes === undefined) {
      return res.status(400).json({ error: "Nothing to update" });
    }
    const episode = await prisma.episode.findUnique({
      where: { id },
      select: {
        episodeNumber: true,
        isPreSeason: true,
        dayKey: true,
        isFinale: true,
        seasonId: true,
        season: { select: { endDate: true, episodes: { select: { id: true, episodeNumber: true, airDate: true, isPreSeason: true } } } },
      },
    });
    if (!episode) return res.status(404).json({ error: "Episode not found" });
    if (episode.isPreSeason) return res.status(400).json({ error: "The pre-season has no air time or length" });

    const data: { airDate?: Date; lengthMinutes?: number | null } = {};
    if (lengthMinutes !== undefined) {
      if (lengthMinutes !== null && !(Number.isInteger(lengthMinutes) && lengthMinutes >= 1 && lengthMinutes <= 600)) {
        return res.status(400).json({ error: "lengthMinutes must be a whole number of minutes from 1 to 600, or null" });
      }
      data.lengthMinutes = lengthMinutes;
    }
    if (airDate !== undefined) {
      // A daily show's day rows get their times from their calendar day.
      if (episode.dayKey) return res.status(400).json({ error: "A daily show's days can't have their air time changed" });
      const airMs = typeof airDate === "string" ? new Date(airDate).getTime() : NaN;
      if (Number.isNaN(airMs)) return res.status(400).json({ error: "airDate must be a date and time" });
      // The finale's air time is the season's end date (see /:id/finale), so
      // moving the finale moves the end date with it instead of being refused.
      if (!episode.isFinale && episode.season.endDate && airMs > episode.season.endDate.getTime()) {
        return res.status(400).json({ error: "Episode air date is after the season's end date" });
      }
      // Episodes are numbered in airing order, so an edit can't move one past
      // its neighbours (renumber by deleting and re-adding instead).
      const others = episode.season.episodes.filter((e) => !e.isPreSeason && e.airDate);
      const prev = others.filter((e) => e.episodeNumber < episode.episodeNumber).sort((a, b) => b.episodeNumber - a.episodeNumber)[0];
      const next = others.filter((e) => e.episodeNumber > episode.episodeNumber).sort((a, b) => a.episodeNumber - b.episodeNumber)[0];
      if (prev && airMs <= prev.airDate!.getTime()) {
        return res.status(400).json({ error: `Episode ${episode.episodeNumber} must air after episode ${prev.episodeNumber}` });
      }
      if (next && airMs >= next.airDate!.getTime()) {
        return res.status(400).json({ error: `Episode ${episode.episodeNumber} must air before episode ${next.episodeNumber}` });
      }
      data.airDate = new Date(airMs);
    }
    const updated = await prisma.$transaction(async (tx) => {
      if (episode.isFinale && data.airDate) {
        await tx.season.update({ where: { id: episode.seasonId }, data: { endDate: data.airDate } });
      }
      return tx.episode.update({ where: { id }, data });
    });
    res.json(updated);
  });

  router.delete("/delete/:id", requireAdmin(prisma), async (req, res) => {
    const { id } = req.params;
    const deletedEpisode = await prisma.episode.delete({
      where: { id },
    });
    res.json(deletedEpisode);
  });
  return router;
}
