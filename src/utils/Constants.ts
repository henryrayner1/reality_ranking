export interface ModalProps {
  displayFlag: boolean;
  setDisplayFlag: (flag: boolean) => void;
  initialIsLogin?: boolean;
}

export interface Ranking {
  id: string;
  userId: string;
  episodeId: string;
  type: string;
  contestantIds: string[];
  // The Traitors' Winner rankings: the team picked to win, whose players
  // come first in contestantIds. Null elsewhere.
  winningTeam?: Team | null;
  episode?: Episode;
}

export interface Episode {
  id: string;
  episodeNumber: number;
  seasonId: string;
  season?: Season;
  airDate?: string;
  dayKey?: string | null;
  isBackfilled?: boolean;
  // The season's pre-season column (episodeNumber 0). See isPreSeasonOpen.
  isPreSeason?: boolean;
  // Marked in Admin as the season's finale (at most one per season).
  isFinale?: boolean;
  // How many contestants leave in this episode (0 = none); a prediction for
  // it must pick exactly this many. Defaults to 1 server-side.
  eliminationCount?: number;
  // The Traitors: how many of eliminationCount are murders (the rest are
  // banishments); each is predicted separately.
  murderCount?: number;
  // Length in minutes when it differs from the show's default
  // (Show.episodeLengthMinutes); null = the default. See getEpisodeLengthMinutes.
  lengthMinutes?: number | null;
  eliminations?: Elimination[];
}

// A user's guess for an upcoming episode (GET /api/predictions/mine). For an
// ordinary episode contestantIds holds the picks; for the finale it's the
// predicted placement order, winner first.
export interface Prediction {
  id: string;
  episodeId: string;
  contestantIds: string[];
  // The Traitors' finale only: the team predicted to win (contestantIds is
  // then empty).
  team?: Team | null;
  // The Traitors: which of contestantIds are murder picks (the rest are
  // banishment picks).
  murderIds?: string[];
  updatedAt: string;
}

export const RankTypes = {
  FAVORITE: "FAVORITE",
  WINNER: "WINNER"
};

export type RankType = keyof typeof RankTypes;

export const AccountTypes = {
  ADMIN: "ADMIN",
  USER: "USER"
} as const;

export type AccountType = typeof AccountTypes[keyof typeof AccountTypes];

export const dwts_nameToImage: Record<number, Record<string,string>> = {
  34:  {
    "Jen": "./src/assets/DWTS/season_34/jen.jpg",
    "Hilaria": "./src/assets/DWTS/season_34/hilaria.jpg",
    "Jordan": "./src/assets/DWTS/season_34/jordan.jpg",    
    "Baron": "./src/assets/DWTS/season_34/baron.jpg",
    "Alix": "./src/assets/DWTS/season_34/alix.jpg",
    "Dylan": "./src/assets/DWTS/season_34/dylan.jpg",
    "Corey": "./src/assets/DWTS/season_34/corey.jpg",
    "Danielle": "./src/assets/DWTS/season_34/danielle.jpg",
    "Elaine": "./src/assets/DWTS/season_34/elaine.jpg",
    "Scott": "./src/assets/DWTS/season_34/scott.jpg",
    "Robert": "./src/assets/DWTS/season_34/robert.jpg",
    "Lauren": "./src/assets/DWTS/season_34/lauren.jpg",
    "Whitney": "./src/assets/DWTS/season_34/whitney.jpg",
    "Andy": "./src/assets/DWTS/season_34/andy.jpg"
  }
};

export const rpdr_nameToImage: Record<number, Record<string,string>> = {
  18: {
    "Athena": "./src/assets/RPDR/season_18/athena.png",
    "Briar": "./src/assets/RPDR/season_18/briar.png",
    "Ciara": "./src/assets/RPDR/season_18/ciara.png",
    "Darlene": "./src/assets/RPDR/season_18/darlene.png",
    "DD": "./src/assets/RPDR/season_18/dd.png",
    "Discord": "./src/assets/RPDR/season_18/discord.png",
    "Jane": "./src/assets/RPDR/season_18/jane.png",
    "Juicy": "./src/assets/RPDR/season_18/juicy.png",
    "Kenya": "./src/assets/RPDR/season_18/kenya.png",
    "Mandy": "./src/assets/RPDR/season_18/mandy.png",
    "Mia": "./src/assets/RPDR/season_18/mia.png",
    "Myki": "./src/assets/RPDR/season_18/myki.png",
    "Nini": "./src/assets/RPDR/season_18/nini.png",
    "Vita": "./src/assets/RPDR/season_18/vita.png"
  }
};

export const nameToImage: Record<string,Record<string, Record<string,string>>> = {
  "dwts": dwts_nameToImage,
  "rpdr": rpdr_nameToImage
}

export const totalContestants = Object.keys(dwts_nameToImage[34]).length;

export const eliminatedContestants = {
  1: [],
  2: ["Corey", "Baron"],
  3: ["Corey", "Baron", "Lauren"],
  4: ["Corey", "Baron", "Lauren", "Hilaria"],
}

export const RankingModes = {
  EPISODE: "EPISODE",
  DAILY: "DAILY",
} as const;

export type RankingMode = typeof RankingModes[keyof typeof RankingModes];

export const ShowFormats = {
  STANDARD: "STANDARD",
  // The Traitors: Murdered/Banished eliminations and Faithful/Traitor teams.
  TRAITORS: "TRAITORS",
} as const;

export type ShowFormat = typeof ShowFormats[keyof typeof ShowFormats];

export const Teams = {
  FAITHFUL: "FAITHFUL",
  TRAITOR: "TRAITOR",
} as const;

export type Team = typeof Teams[keyof typeof Teams];

export interface Show {
  id: string;
  name: string;
  seasons?: Season[];
  // The show's current season (see getCurrentSeason); null only when the
  // show has no seasons.
  currentSeasonId?: string | null;
  network?: string;
  rankingMode?: RankingMode;
  logoUrl?: string | null;
  // Predictions page shows full names instead of first names.
  displayFullName?: boolean;
  format?: ShowFormat;
  // Default episode length in minutes (60 server-side); ranking opens, and
  // the next prediction opens, once an episode has finished.
  episodeLengthMinutes?: number;
}

export interface Season {
  id: string;
  showId: string;
  contestants: Contestant[];
  seasonNumber: number;
  episodes?: Episode[];
  premiereDate?: string | null;
  // When pre-season ranking opens; null = no pre-season column.
  startDate?: string | null;
  endDate?: string | null;
}

export interface Contestant {
  id: string;
  name: string;
  seasonId: string;
  photoUrl?: string;
  status?: 'ACTIVE' | 'ELIMINATED';
  createdAt?: string;
  firstNameHasSpace?: boolean;
  // Used instead of the first name wherever a first name is shown.
  nickname?: string | null;
  // The Traitors only: the team they ended on, and the episode a Faithful was
  // recruited as a Traitor in (see getTeamAsOf).
  team?: Team | null;
  recruitedEpisodeId?: string | null;
}

export const EliminationTypes = {
  ELIMINATED: "ELIMINATED",
  QUIT: "QUIT",
  MEDICAL: "MEDICAL",
  WINNER: "WINNER",
  RUNNER_UP: "RUNNER_UP",
  // The Traitors
  MURDERED: "MURDERED",
  BANISHED: "BANISHED",
} as const;

export type EliminationType = typeof EliminationTypes[keyof typeof EliminationTypes];

// Episode-grouped shape returned by GET /api/eliminations/
export interface Elimination {
  episodeId: string;
  episodeNumber: number;
  seasonId: string;
  contestantIds: string[];
  eliminationType: string;
  // contestantId -> final placement (1 = winner) for finalists placed in this episode.
  placements?: Record<string, number>;
}

// Single elimination record, e.g. from GET /api/eliminations/bySeason/:seasonId
export interface EliminationEntry {
  id: string;
  episodeId: string;
  contestantId: string;
  eliminationType: EliminationType;
  // Final placement (1 = winner, 2 = runner-up, ...); null for an ordinary elimination.
  placement?: number | null;
  episode?: { episodeNumber: number };
}

// Shape returned by GET /api/rankings/insights/:seasonId
export interface InsightsEpisode {
  episodeId: string;
  episodeNumber: number;
  isBackfilled?: boolean;
  contestantAverages: { contestantId: string; averagePosition: number }[];
  // The Traitors' Winner rankings: how many picked each team to win.
  teamVotes?: Record<Team, number>;
}

export interface InsightsOverall {
  contestantId: string;
  overallAveragePosition: number | null;
}

// One aired episode's anonymous prediction totals
// (GET /api/predictions/insights/:seasonId). For the finale, votes count
// predicted winners only.
export interface PredictionInsightsEpisode {
  episodeId: string;
  episodeNumber: number;
  isFinale: boolean;
  // The Traitors' pre-season "Who will be the Traitors?" picks (episodeNumber 0);
  // votes count how often each contestant was picked as a Traitor.
  isPreSeason?: boolean;
  predictorCount: number;
  votes: Record<string, number>;
  // Finale only: contestantId -> how many predictions put them at each
  // placement (index 0 = winner, 1 = 2nd, ...).
  placementVotes?: Record<string, number[]>;
  // Traitors finale only: how many predicted each team to win (votes and
  // placementVotes are then empty).
  teamVotes?: Record<Team, number>;
  // Traitors episodes with murders: how often each contestant was picked to
  // be murdered; their banishment picks are votes minus these.
  murderVotes?: Record<string, number>;
}

export interface InsightsResponse {
  seasonId: string;
  type: RankType;
  episodes: InsightsEpisode[];
  overall: InsightsOverall[];
}
