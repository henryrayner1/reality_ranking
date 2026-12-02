// The Traitors' Winner ranking: users rank each team's players separately and
// pick which team wins, and the saved order stacks the winning team first.
// These are duplicated by hand from getWinnerGroupTeam/getWinnerTeamGroups in
// src/utils/util.ts on the frontend; keep the two in sync, or the page builds
// an order the server then refuses.

type Team = "FAITHFUL" | "TRAITOR";

type TeamContestant = { id: string; team: Team | null; recruitedEpisodeId: string | null };
type SeasonEpisode = { id: string; episodeNumber: number };

// Which team a contestant was on as of an episode (a recruited Faithful is a
// Traitor from their recruitment episode on). Same as the frontend's
// getTeamAsOf.
const getTeamAsOf = (contestant: TeamContestant, episodeNumber: number, episodes: SeasonEpisode[]): Team | null => {
  if (!contestant.team) return null;
  if (contestant.team === "FAITHFUL" || !contestant.recruitedEpisodeId) return contestant.team;
  const recruitedIn = episodes.find((e) => e.id === contestant.recruitedEpisodeId)?.episodeNumber;
  if (recruitedIn === undefined) return "TRAITOR";
  return episodeNumber >= recruitedIn ? "TRAITOR" : "FAITHFUL";
};

// For grouping, a contestant with no team set counts as a Faithful: episode 1
// reveals every Traitor, so admins only need to mark those.
export const getWinnerGroupTeam = (contestant: TeamContestant, episodeNumber: number, episodes: SeasonEpisode[]): Team =>
  getTeamAsOf(contestant, episodeNumber, episodes) ?? "FAITHFUL";

export type WinnerTeamSeason = {
  contestants: TeamContestant[];
  episodes: (SeasonEpisode & { eliminations: { contestantId: string }[] })[];
};

// Checks a Traitors Winner ranking's team pick. Returns the winningTeam to
// store (null when the episode isn't split into two teams: only one team
// still has players, e.g. before any Traitor has been marked), or an error.
export const checkWinningTeam = (
  contestantIds: string[],
  winningTeam: unknown,
  episodeNumber: number,
  season: WinnerTeamSeason
): { winningTeam: Team | null } | { error: string } => {
  if (winningTeam != null && winningTeam !== "FAITHFUL" && winningTeam !== "TRAITOR") {
    return { error: "winningTeam must be FAITHFUL or TRAITOR" };
  }
  // Winner rule: anyone who went home in this episode or earlier is out of
  // the ranked list.
  const out = new Set(
    season.episodes.filter((e) => e.episodeNumber <= episodeNumber).flatMap((e) => e.eliminations.map((x) => x.contestantId))
  );
  const teamOf = new Map(season.contestants.map((c) => [c.id, getWinnerGroupTeam(c, episodeNumber, season.episodes)]));
  const stillIn = season.contestants.filter((c) => !out.has(c.id));
  const teamsLeft = new Set(stillIn.map((c) => teamOf.get(c.id)));
  if (teamsLeft.size < 2) return { winningTeam: null };
  if (winningTeam == null) return { error: "Pick which team wins (Faithfuls or Traitors)" };
  let seenOther = false;
  for (const id of contestantIds) {
    if (out.has(id) || !teamOf.has(id)) continue;
    if (teamOf.get(id) === winningTeam) {
      if (seenOther) {
        return { error: "The winning team's players must be ranked above the other team's (the page and server may disagree on someone's team)" };
      }
    } else {
      seenOther = true;
    }
  }
  return { winningTeam: winningTeam as Team };
};
