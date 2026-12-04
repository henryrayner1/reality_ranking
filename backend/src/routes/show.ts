import { PrismaClient } from "@prisma/client";
import { Router } from "express";
import { requireAdmin } from "../utils/auth.js";
import fs from "fs";
import path from "path";
import { ensureTodaysDailyEpisode, ensureTodaysDailyEpisodesForAllShows } from "../utils/dailyEpisode.js";
import { ensurePreSeasonEpisode } from "../utils/preSeasonEpisode.js";

export default function showsRouter(prisma: PrismaClient) {
    const router = Router();
    const uploadsDirectory = path.resolve(process.cwd(), "uploads");

    if (!fs.existsSync(uploadsDirectory)) {
        fs.mkdirSync(uploadsDirectory, { recursive: true });
    }

    const toFolderSegment = (value: string) =>
        value
            .trim()
            .toLowerCase()
            .replace(/['’]/g, "")
            .replace(/[^a-z0-9]+/g, "-")
            .replace(/^-+|-+$/g, "") || "unknown";

    router.get("/", async (req, res) => {
        await ensureTodaysDailyEpisodesForAllShows(prisma);

        const shows = await prisma.show.findMany({
            orderBy: { createdAt: 'asc' },
            include: {
                seasons: {
                    include: {
                        contestants: true,
                        episodes: {
                            include: {
                                eliminations: {
                                    include: {
                                        contestant: true
                                    }
                                }
                            }
                        },
                    }
                }
            }
        });
        res.json(shows);
    });

    router.get("/:showId", async (req, res) => {
        const { showId } = req.params;
        const show = await prisma.show.findUnique({
            where: {
                id: showId
            },
            include: {
                seasons: true
            }
        });
        res.json(show);
    });

    router.get("/current/:showId", async (req, res) => {
        const { showId } = req.params;
        const show = await prisma.show.findUnique({
            where: { id: showId },
            select: { rankingMode: true, currentSeason: { select: { id: true, premiereDate: true, endDate: true } } },
        });
        if (!show?.currentSeason) return res.json(null);
        if (show.rankingMode === "DAILY") await ensureTodaysDailyEpisode(prisma, show.currentSeason);

        const currentSeason = await prisma.season.findUnique({
            where: { id: show.currentSeason.id },
            include: {
                contestants: true,
                episodes: true,
            }
        });
        res.json(currentSeason);
    });

    router.post("/add", requireAdmin(prisma), async (req, res) => {
        const payload = req.body?.show ?? req.body;
        if (!payload || !payload.name) {
            return res.status(400).json({ error: "name is required" });
        }

        const newShow = await prisma.show.create({
            data: {
                name: payload.name,
                network: payload.network ?? "",
                rankingMode: payload.rankingMode ?? "EPISODE"
            }
        });

        const showFolderName = toFolderSegment(newShow.name);
        const showFolderPath = path.join(uploadsDirectory, showFolderName);
        fs.mkdirSync(showFolderPath, { recursive: true });

        res.json(newShow);
    });

    // Only updates the fields actually present in the body (logoUrl: null
    // clears the logo), so changing one setting never wipes another.
    router.post("/update", requireAdmin(prisma), async (req, res) => {
        const { showId, rankingMode, logoUrl, displayFullName, format, episodeLengthMinutes } = req.body;
        if (!showId) {
            return res.status(400).json({ error: "showId is required" });
        }
        const data: { rankingMode?: "EPISODE" | "DAILY"; logoUrl?: string | null; displayFullName?: boolean; format?: "STANDARD" | "TRAITORS"; episodeLengthMinutes?: number } = {};
        if (episodeLengthMinutes !== undefined) {
            if (!(Number.isInteger(episodeLengthMinutes) && episodeLengthMinutes >= 1 && episodeLengthMinutes <= 600)) {
                return res.status(400).json({ error: "episodeLengthMinutes must be a whole number of minutes from 1 to 600" });
            }
            data.episodeLengthMinutes = episodeLengthMinutes;
        }
        if (format !== undefined) {
            if (format !== "STANDARD" && format !== "TRAITORS") {
                return res.status(400).json({ error: "format must be STANDARD or TRAITORS" });
            }
            data.format = format;
        }
        if (displayFullName !== undefined) {
            if (typeof displayFullName !== "boolean") {
                return res.status(400).json({ error: "displayFullName must be true or false" });
            }
            data.displayFullName = displayFullName;
        }
        if (rankingMode !== undefined) {
            if (rankingMode !== "EPISODE" && rankingMode !== "DAILY") {
                return res.status(400).json({ error: "rankingMode must be EPISODE or DAILY" });
            }
            data.rankingMode = rankingMode;
        }
        if (logoUrl !== undefined) {
            if (logoUrl !== null && typeof logoUrl !== "string") {
                return res.status(400).json({ error: "logoUrl must be a string or null" });
            }
            data.logoUrl = logoUrl;
        }
        if (Object.keys(data).length === 0) {
            return res.status(400).json({ error: "Nothing to update" });
        }
        const updatedShow = await prisma.show.update({
            where: { id: showId },
            data
        });
        res.json(updatedShow);
    });

    router.post("/updateSeason", requireAdmin(prisma), async (req, res) => {
        const { seasonId, premiereDate, endDate, startDate } = req.body;
        if (!seasonId) {
            return res.status(400).json({ error: "seasonId is required" });
        }
        // Only touch the fields actually sent (null clears one) — the premiere
        // date and end date are saved independently from the admin UI, so an
        // unconditional `premiereDate ?? null` would wipe the premiere date
        // whenever only the end date is being saved.
        const updatedSeason = await prisma.season.update({
            where: { id: seasonId },
            data: {
                ...(premiereDate !== undefined && { premiereDate }),
                ...(endDate !== undefined && { endDate }),
                ...(startDate !== undefined && { startDate }),
            }
        });
        // Clearing the start date leaves the pre-season row (and any rankings
        // on it) in place; the frontend just stops showing it without a
        // startDate, and setting one again brings the same column back.
        if (startDate) await ensurePreSeasonEpisode(prisma, seasonId);
        res.json(updatedSeason);
    });

    // Points the show at one of its own seasons (Show.currentSeasonId).
    // Returns null if the season doesn't exist or belongs to another show.
    const setCurrentSeason = async (showId: string, seasonId: string) => {
        const season = await prisma.season.findUnique({ where: { id: seasonId } });
        if (!season || season.showId !== showId) return null;
        await prisma.show.update({ where: { id: showId }, data: { currentSeasonId: seasonId } });
        return season;
    };

    router.post("/changeCurrentSeason", requireAdmin(prisma), async (req, res) => {
        const { showId, newSeasonId } = req.body;
        if (!showId || !newSeasonId) {
            return res.status(400).json({ error: "showId and newSeasonId are required" });
        }
        const updatedSeason = await setCurrentSeason(showId, newSeasonId);
        if (!updatedSeason) {
            return res.status(404).json({ error: "Season not found for this show" });
        }
        res.json(updatedSeason);
    });

    router.post("/addSeason", requireAdmin(prisma), async (req, res) => {
        const randomId = Math.random().toString(36).substring(2, 12);
        const { showId, seasonNumber, makeCurrent, premiereDate } = req.body;
        if (!showId || !seasonNumber) {
            return res.status(400).json({ error: "showId and seasonNumber are required" });
        }
        const show = await prisma.show.findUnique({
            where: { id: showId },
            select: { name: true, currentSeasonId: true }
        });
        if (!show) {
            return res.status(404).json({ error: "Show not found" });
        }
        const newSeason = await prisma.season.create({
            data: {
                id: randomId,
                showId: showId,
                seasonNumber: seasonNumber,
                premiereDate: premiereDate ?? null
            }
        });
        // A show's first season is always its current one.
        if (makeCurrent || !show.currentSeasonId) {
            await setCurrentSeason(showId, newSeason.id);
        }

        if (show.name) {
            const showFolderName = toFolderSegment(show.name);
            const seasonFolderName = `season_${newSeason.seasonNumber}`;
            const seasonFolderPath = path.join(uploadsDirectory, showFolderName, seasonFolderName, "contestants");
            fs.mkdirSync(seasonFolderPath, { recursive: true });
        }

        res.json(newSeason);
    });

    router.delete("/deleteSeason/:seasonId", requireAdmin(prisma), async (req, res) => {
        const { seasonId } = req.params;
        await prisma.$transaction(async (tx) => {
            const season = await tx.season.delete({
                where: { id: seasonId },
                select: { showId: true, currentOfShow: { select: { id: true } } },
            });
            // Deleting the current season sets Show.currentSeasonId to null
            // (onDelete: SetNull); move the show to its highest-numbered
            // remaining season instead, if it has one.
            if (season.currentOfShow) {
                const fallback = await tx.season.findFirst({
                    where: { showId: season.showId },
                    orderBy: { seasonNumber: "desc" },
                    select: { id: true },
                });
                if (fallback) {
                    await tx.show.update({ where: { id: season.showId }, data: { currentSeasonId: fallback.id } });
                }
            }
        });
        res.json({ success: true });
    });

    router.delete("/delete/:showId", requireAdmin(prisma), async (req, res) => {
        const { showId } = req.params;
        await prisma.show.delete({
            where: {
                id: showId
            }
        });
        res.json({ success: true });
    });

    return router;
}