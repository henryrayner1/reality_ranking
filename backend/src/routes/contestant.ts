import { PrismaClient } from "@prisma/client";
import { Router } from "express";
import { requireAdmin } from "../utils/auth.js";

// Trimmed nickname; "" or null clears it, undefined means "not sent".
const parseNickname = (nickname: unknown): string | null | undefined => {
    if (nickname === undefined) return undefined;
    if (typeof nickname !== "string") return null;
    return nickname.trim() || null;
};

// The Traitors team: "FAITHFUL"/"TRAITOR", null clears it, undefined means
// "not sent". Anything else is rejected by the caller (returns false).
const parseTeam = (team: unknown): "FAITHFUL" | "TRAITOR" | null | undefined | false => {
    if (team === undefined) return undefined;
    if (team === null || team === "") return null;
    return team === "FAITHFUL" || team === "TRAITOR" ? team : false;
};

// Recruitment episode id; "" or null clears it, undefined means "not sent".
const parseRecruitedEpisodeId = (id: unknown): string | null | undefined | false => {
    if (id === undefined) return undefined;
    if (id === null || id === "") return null;
    return typeof id === "string" ? id : false;
};

export default function contestantsRouter(prisma: PrismaClient) {
    const router = Router();

    router.get("/", async (req, res) => {
        const contestants = await prisma.contestant.findMany({
            orderBy: {
                name: 'asc'
            }
        });
        res.json(contestants);
    });

    router.get("/bySeason/:seasonId", async (req, res) => {
        const { seasonId } = req.params;
        const contestants = await prisma.contestant.findMany({
            where: {
                seasonId: seasonId
            },
            orderBy: {
                name: 'asc'
            }
        });
        res.json(contestants);
    });

    router.get("/byShow/:showId", async (req, res) => {
        const { showId } = req.params;
        const contestants = await prisma.contestant.findMany({
            where: {
                season: {
                    showId: showId
                }
            },
            orderBy: {
                name: 'asc'
            }
        });
        res.json(contestants);
    });

    router.post("/add", requireAdmin(prisma), async (req, res) => {
        const { name, seasonId, photoUrl, firstNameHasSpace, nickname } = req.body;
        if (!name || !seasonId) {
            return res.status(400).json({ error: "name and seasonId are required" });
        }
        const team = parseTeam(req.body.team);
        const recruitedEpisodeId = parseRecruitedEpisodeId(req.body.recruitedEpisodeId);
        if (team === false || recruitedEpisodeId === false) {
            return res.status(400).json({ error: "team must be FAITHFUL, TRAITOR or null; recruitedEpisodeId a string or null" });
        }
        const newContestant = await prisma.contestant.create({
            data: {
                name,
                seasonId: seasonId,
                photoUrl: photoUrl || ".src/assets/contestant_placeholder.png",
                firstNameHasSpace: !!firstNameHasSpace,
                nickname: parseNickname(nickname) ?? null,
                team: team ?? null,
                recruitedEpisodeId: recruitedEpisodeId ?? null
            }
        });
        res.json(newContestant);
    });

    router.patch("/:contestantId", requireAdmin(prisma), async (req, res) => {
        const { contestantId } = req.params;
        const { name, photoUrl, firstNameHasSpace } = req.body;
        const nickname = parseNickname(req.body.nickname);
        const team = parseTeam(req.body.team);
        const recruitedEpisodeId = parseRecruitedEpisodeId(req.body.recruitedEpisodeId);
        if (team === false || recruitedEpisodeId === false) {
            return res.status(400).json({ error: "team must be FAITHFUL, TRAITOR or null; recruitedEpisodeId a string or null" });
        }
        const updatedContestant = await prisma.contestant.update({
            where: {
                id: contestantId
            },
            data: {
                ...(name !== undefined && { name }),
                ...(photoUrl !== undefined && { photoUrl }),
                ...(firstNameHasSpace !== undefined && { firstNameHasSpace: !!firstNameHasSpace }),
                ...(nickname !== undefined && { nickname }),
                ...(team !== undefined && { team }),
                ...(recruitedEpisodeId !== undefined && { recruitedEpisodeId })
            }
        });
        res.json(updatedContestant);
    });

    router.delete("/delete/:contestantId", requireAdmin(prisma), async (req, res) => {
        const { contestantId } = req.params;
        await prisma.contestant.delete({
            where: {
                id: contestantId
            }
        });
        res.json({ success: true });
    });

    router.post("/addMany", requireAdmin(prisma), async (req, res) => {
        const contestantsList = req.body.contestantsList;
        if (!contestantsList || !Array.isArray(contestantsList)) {
            return res.status(400).json({ error: "contestantsList is required and should be an array" });
        }
        const newContestants = await prisma.contestant.createMany({
            data: contestantsList.map((contestant: { name: string; seasonId: string }) => ({
                name: contestant.name,
                seasonId: contestant.seasonId,
                photoUrl: ".src/assets/contestant_placeholder.png"
            }))
        });
        res.json(newContestants);
    });
    

    return router;
}