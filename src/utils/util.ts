import type { Contestant, Elimination, EliminationEntry, Episode, InsightsResponse, Prediction, PredictionInsightsEpisode, Ranking, RankType, Season, Show, ShowFormat, Team } from "./Constants";
import { backendUrl } from "./apiBase";

// Fired on window when the backend rejects the stored token (401). App
// listens for it to log the user out in Redux and open the login modal.
export const SESSION_EXPIRED_EVENT = 'auth:session-expired';

// Every request carries the logged-in user's token (if any); the backend
// requires it on admin routes and on the user's own data (rankings,
// predictions), and ignores it everywhere else.
const apiFetch = async (path: string, init?: RequestInit) => {
  const token = checkUserLoggedIn()?.token;
  if (!token) return fetch(backendUrl(path), init);
  const headers = new Headers(init?.headers);
  headers.set('Authorization', `Bearer ${token}`);
  const res = await fetch(backendUrl(path), { ...init, headers });
  // A 401 on a request that carried a token means the server no longer
  // accepts it (expired, or AUTH_TOKEN_SECRET rotated). Without this the
  // page kept looking logged in while every token-scoped read failed and
  // rendered as empty data (e.g. "No prediction"). Only clear the session
  // if it's still the one we sent, in case the user logged in again meanwhile.
  if (res.status === 401 && checkUserLoggedIn()?.token === token) {
    localStorage.removeItem('user');
    window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
  }
  return res;
};

// The token's expiry (ms), read from its (base64url JSON) payload; null if
// it can't be decoded. Only used to log out early on the client: the server
// still verifies the signature and expiry on every request.
const getTokenExpiry = (token: string): number | null => {
  try {
    const payload = token.split('.')[0].replace(/-/g, '+').replace(/_/g, '/');
    const { exp } = JSON.parse(atob(payload));
    return typeof exp === 'number' ? exp : null;
  } catch {
    return null;
  }
};

export const getUserId = async (email: string) => {
  const userRes = await apiFetch(`/api/users/lookup?email=${email}`);
  if (!userRes.ok) throw new Error('Failed to fetch userId');
  const userData = await userRes.json();
  const userId = userData.id;
  return userId;
};

export const userLogin = async (email: string, password: string) => {
  const loginRes = await apiFetch('/api/users/login', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ email, password }),
  });
  if (loginRes.status === 404) { throw new Error('User not found'); }
  if (loginRes.status === 401) { throw new Error('Invalid password'); }
  if (!loginRes.ok) {
    const msg = await loginRes.text().catch(() => 'Login failed');
    throw new Error(msg);
  }

  const loginData = await loginRes.json();
  localStorage.setItem('user', JSON.stringify(loginData));
  return loginData;
};

export const userLogout = () => {
  localStorage.removeItem('user');
};

export const createUser = async (email: string, password: string) => {
  const createRes = await apiFetch('/api/users/create', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ email, password }),
  });
  if (!createRes.ok) {
    const body = await createRes.json().catch(() => null);
    throw new Error(body?.error ?? 'Account creation failed');
  }
  const createData = await createRes.json();
  localStorage.setItem('user', JSON.stringify(createData));
  return createData;
};

export const checkUserLoggedIn = () => {
  const userStr = localStorage.getItem('user');
  if (userStr) {
    try {
      const user = JSON.parse(userStr);
      // A session saved before login tokens existed has no token, and an
      // expired token is rejected by every token-scoped route, so treat
      // either as logged out rather than looking logged in while every
      // request for the user's own data fails.
      const exp = user?.token ? getTokenExpiry(user.token) : null;
      if (user && user.id && user.email && user.token && (exp === null || exp > Date.now())) {
        return user;
      }
      localStorage.removeItem('user');
    } catch (e) {
      console.error('Failed to parse user from localStorage', e);
      return null;
    }
  }
  return null;
};

export const getEpisodes = async () => {
  const episodesRes = await apiFetch('/api/episodes/');
  if (!episodesRes.ok) throw new Error('Failed to fetch episodes');
  const episodesData = await episodesRes.json();
  episodesData.sort((a: any, b: any) => a.episodeNumber - b.episodeNumber);
  return episodesData;
};

export const getEpisodesByShow = async (showId: string) => {
  const episodesRes = await apiFetch(`/api/episodes/byShow/${showId}`);
  if (!episodesRes.ok) throw new Error('Failed to fetch episodes');
  const episodesData = await episodesRes.json();
  return episodesData;
};

export const addEpisode = async ( episode: Partial<Episode>) => {
  const createRes = await apiFetch('/api/episodes/create', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    // lengthMinutes only for an episode that differs from the show's default.
    body: JSON.stringify({ seasonId: episode.seasonId, airDate: episode.airDate, lengthMinutes: episode.lengthMinutes }),
  });
  if (!createRes.ok) {
    const msg = await createRes.text().catch(() => 'Failed to create episode');
    throw new Error(msg);
  }
  const createData = await createRes.json();
  return createData;
}

export const deleteEpisode = async (episodeId: string) => {
  const deleteRes = await apiFetch(`/api/episodes/delete/${episodeId}`, {
    method: 'DELETE',
  });
  if (!deleteRes.ok) {
    const msg = await deleteRes.text().catch(() => 'Failed to delete episode');
    throw new Error(msg);
  }
  const deleteData = await deleteRes.json();
  return deleteData;
};

// Edits an episode's air time and/or length (null = the show's default).
// Throws with the server's message, e.g. an air time out of order with the
// neighbouring episodes.
export const updateEpisode = async (episodeId: string, changes: { airDate?: string; lengthMinutes?: number | null }) => {
  const res = await apiFetch(`/api/episodes/${episodeId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(changes),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(body?.error ?? 'Failed to update episode');
  }
  return res.json();
};

export const setEpisodeFinale = async (episodeId: string, isFinale: boolean) => {
  const res = await apiFetch(`/api/episodes/${episodeId}/finale`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ isFinale }),
  });
  if (!res.ok) {
    const msg = await res.text().catch(() => 'Failed to update episode');
    throw new Error(msg);
  }
  return res.json();
};

export const setEpisodeEliminationCount = async (episodeId: string, eliminationCount: number) => {
  const res = await apiFetch(`/api/episodes/${episodeId}/eliminationCount`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ eliminationCount }),
  });
  if (!res.ok) {
    const msg = await res.text().catch(() => 'Failed to update episode');
    throw new Error(msg);
  }
  return res.json();
};

// The Traitors: how many murders and banishments an episode has.
export const setEpisodeMurderBanishCounts = async (episodeId: string, murderCount: number, banishCount: number) => {
  const res = await apiFetch(`/api/episodes/${episodeId}/eliminationCount`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ murderCount, banishCount }),
  });
  if (!res.ok) {
    const msg = await res.text().catch(() => 'Failed to update episode');
    throw new Error(msg);
  }
  return res.json();
};

export const getMyPredictions = async (seasonId: string): Promise<Prediction[]> => {
  const res = await apiFetch(`/api/predictions/mine?seasonId=${encodeURIComponent(seasonId)}`);
  if (!res.ok) throw new Error('Failed to fetch predictions');
  return res.json();
};

// A Traitors finale prediction sends a team and no contestants.
// murderIds: The Traitors' murder picks, out of contestantIds.
export const savePrediction = async (episodeId: string, contestantIds: string[], team?: Team, murderIds?: string[]): Promise<Prediction> => {
  const res = await apiFetch('/api/predictions', {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(team ? { episodeId, team } : murderIds?.length ? { episodeId, contestantIds, murderIds } : { episodeId, contestantIds }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(body?.error ?? 'Failed to save prediction');
  }
  return res.json();
};

// The logged-in user's own rankings, scoped by their token (no userId param).
export const getUserRankings = async () => {
  const rankingsRes = await apiFetch('/api/rankings/mine');
  if (!rankingsRes.ok) throw new Error('Failed to fetch user rankings');
  const rankingsData = await rankingsRes.json();
  return rankingsData;
};

export const submitRanking = async (userId: string, episodeId: string, rankings: string[], type: string) => {
  const submitRes = await apiFetch('/api/rankings/create', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ userId, episodeId, rankings, type }),
  });
  if (!submitRes.ok) {
    const msg = await submitRes.text().catch(() => 'Failed to submit rankings');
    throw new Error(msg);
  }
  const submitData = await submitRes.json();
  return submitData;
};

// A Traitors Winner ranking sends teamOrders (one order per team) instead of
// rankings; the server stacks them.
export const submitRankings = async (rankingsList: ({ userId: string; episodeId: string; type: string; winningTeam?: Team | null } & ({ rankings: string[] } | { teamOrders: Record<Team, string[]> }))[]) => {
  
  const submitRes = await apiFetch('/api/rankings/createMany', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ rankingsList }),
  });
  if (!submitRes.ok) {
    const msg = await submitRes.text().catch(() => 'Failed to submit rankings');
    throw new Error(msg);
  }
  const submitData = await submitRes.json();
  return submitData;
};

// Admin-only: replace a submitted ranking's order.
export const updateRanking = async ({ id, contestantIds, teamOrders, winningTeam }: { id: string; contestantIds?: string[]; teamOrders?: Record<Team, string[]>; winningTeam?: Team | null }) => {
  const response = await apiFetch(`/api/rankings/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      ...(teamOrders ? { teamOrders } : { contestantIds }),
      ...(winningTeam === undefined ? {} : { winningTeam }),
    }),
  });
  if (!response.ok) {
    const msg = await response.text().catch(() => '');
    throw new Error(msg || `Failed to update ranking: ${response.status}`);
  }
  return response.json();
};

export const getRanking = async (rankingId: string) => {
  const rankingRes = await apiFetch('/api/rankings/fetchRanking', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ ranking_id: rankingId }),
  });
  if (!rankingRes.ok) {
    const msg = await rankingRes.text().catch(() => 'Failed to fetch ranking');
    throw new Error(msg);
  }
  const rankingData = await rankingRes.json();
  return rankingData;
}

export const addElimination = async (elimination: Partial<EliminationEntry>) => {
  const elimRes = await apiFetch('/api/eliminations/add', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ episodeId: elimination.episodeId, contestantId: elimination.contestantId, eliminationType: elimination.eliminationType, placement: elimination.placement ?? null }),
  });
  if (!elimRes.ok) {
    const msg = await elimRes.text().catch(() => 'Failed to add elimination');
    throw new Error(msg);
  }
  const elimData = await elimRes.json();
  return elimData;
};

export const deleteElimination = async (eliminationId: string) => {
  const deleteRes = await apiFetch(`/api/eliminations/delete/${eliminationId}`, {
    method: 'DELETE',
  });
  if (!deleteRes.ok) {
    const msg = await deleteRes.text().catch(() => 'Failed to delete elimination');
    throw new Error(msg);
  }
  const deleteData = await deleteRes.json();
  return deleteData;
};

export const getEliminations = async () => {
  const elimRes = await apiFetch('/api/eliminations/');
  if (!elimRes.ok) throw new Error('Failed to fetch eliminations');
  const elimData = await elimRes.json();
  return elimData;
};

export const getEliminationsBySeason = async (seasonId: string) => {
  const elimRes = await apiFetch(`/api/eliminations/bySeason/${seasonId}`);
  if (!elimRes.ok) throw new Error('Failed to fetch eliminations');
  const elimData = await elimRes.json();
  return elimData;
};

export const getRankingsInsights = async (seasonId: string, type: string) => {
  const insightsRes = await apiFetch(`/api/rankings/insights/${seasonId}?type=${type}`);
  if (!insightsRes.ok) throw new Error('Failed to fetch rankings insights');
  const insightsData = await insightsRes.json();
  return insightsData;
};

export const getPredictionInsights = async (seasonId: string): Promise<PredictionInsightsEpisode[]> => {
  const res = await apiFetch(`/api/predictions/insights/${encodeURIComponent(seasonId)}`);
  if (!res.ok) throw new Error('Failed to fetch prediction insights');
  return res.json();
};

export const addManyEliminations = async (eliminationsList: { episodeId: string; contestantIds: string[] }[]) => {
  const elimRes = await apiFetch('/api/eliminations/addMany', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ eliminationsList }),
  });
  if (!elimRes.ok) {
    const msg = await elimRes.text().catch(() => 'Failed to add eliminations');
    throw new Error(msg);
  }
  const elimData = await elimRes.json();
  return elimData;
};

export const getContestantEliminationStatus = (eliminations: any, contestantId: string, episodeNumber: number) => {
  for (const episodeId in eliminations) {
    const episodeData = eliminations[episodeId];
    if (episodeData.episodeNumber <= episodeNumber && episodeData.contestant_ids.includes(contestantId)) {
      return true;
    }
  }
  return false;
};

export const getEliminationOrder = (
  eliminations: Elimination[],
  episodeNumber: number,
  getContestantName: (contestantId: string) => string = () => ""
) => {
  // Deduped: a contestant appearing in more than one elimination record (e.g. a
  // duplicate admin entry) must only ever occupy one row in the ranking grid —
  // otherwise every later episode column drifts by however many times they're
  // double-counted.
  const eliminatedContestants: string[] = [];
  for (const episodeData of eliminations) {
    if (episodeData.episodeNumber <= episodeNumber) {
      // Both callers immediately .reverse() the full returned array to render
      // the eliminated bucket most-recent-elimination-first, which also flips
      // each same-episode tie group's internal order — sort descending here
      // so a double (or larger) elimination ends up ascending alphabetically
      // (A→Z, top-to-bottom) in the actual rendered bucket, matching the
      // tie-break convention used by the Insights table's elimination backfill
      // (InsightsRankingTable.tsx's getEliminationBackfillIds) instead of the
      // arbitrary order eliminations happen to be stored in the backend.
      const tiedContestantIds = [...episodeData.contestantIds].sort((a, b) =>
        getContestantName(b).localeCompare(getContestantName(a))
      );
      for (const contestantId of tiedContestantIds) {
        if (!eliminatedContestants.includes(contestantId)) {
          eliminatedContestants.push(contestantId);
        }
      }
    }
  }
  return eliminatedContestants;
}

// The last episode whose eliminations count as "eliminated" in an episode's
// ranking column. Favorite keeps a contestant in the ranked list through the
// episode they go home in (they're greyed out from the next one), so their
// final Favorite rank is real and the column matches the field the
// predictions were made against. Winner greys them out that same episode.
// Anything without a type (old callers, fixtures) gets the Winner rule.
// Duplicated by hand in backend/src/routes/rankings.ts (normalizeRankedIds).
export const getEliminatedThrough = (type: RankType | string | undefined, episodeNumber: number) =>
  type === "FAVORITE" ? episodeNumber - 1 : episodeNumber;

// Contestants who went home in exactly this episode, A-Z.
export const getEliminatedInEpisode = (
  eliminations: Elimination[],
  episodeNumber: number,
  getContestantName: (contestantId: string) => string = () => ""
) => {
  const before = new Set(getEliminationOrder(eliminations, episodeNumber - 1));
  return getEliminationOrder(eliminations, episodeNumber)
    .filter((id) => !before.has(id))
    .sort((a, b) => getContestantName(a).localeCompare(getContestantName(b)));
};

// A submitted ranking's order with this episode's eliminations applied the
// same way everywhere (ranking page, Insights, the insights endpoint):
// - FAVORITE: anyone who went home this episode but isn't in the ranking
//   (every ranking submitted before this rule existed, and any submitted
//   after the elimination was logged by an old client) is ranked last.
// - WINNER: anyone who went home this episode is always ranked last, so
//   their Winner line ends at the bottom of the field.
// leavingIds should be A-Z (getEliminatedInEpisode); several leaving at once
// are appended in that order. Stored rankings are never rewritten.
export const normalizeRankedIds = (contestantIds: string[], type: RankType | string | undefined, leavingIds: string[]) => {
  if (leavingIds.length === 0) return contestantIds;
  if (type === "FAVORITE") return [...contestantIds, ...leavingIds.filter((id) => !contestantIds.includes(id))];
  return [...contestantIds.filter((id) => !leavingIds.includes(id)), ...leavingIds];
};

// 1-based positions for averaging a ranking, after normalizeRankedIds. Anyone
// the rule put last (every Winner leaver, and Favorite leavers the ranking
// left out) shares last place, so a double elimination's leavers tie at the
// bottom instead of one ranking a place above the other. Favorite leavers the
// user actually ranked keep their real position.
// Duplicated by hand in backend/src/routes/rankings.ts.
export const getRankedPositions = (contestantIds: string[], type: RankType | string | undefined, leavingIds: string[]) => {
  const ranked = normalizeRankedIds(contestantIds, type, leavingIds);
  const forcedLast = new Set(type === "FAVORITE" ? leavingIds.filter((id) => !contestantIds.includes(id)) : leavingIds);
  return ranked.map((contestantId, index) => ({
    contestantId,
    position: forcedLast.has(contestantId) ? ranked.length : index + 1,
  }));
};

// Final placements (contestantId -> 1 for the winner, 2, 3, ...) decided at or
// before the given episode, i.e. in the finale.
export const getPlacements = (eliminations: Elimination[], episodeNumber: number) => {
  const placements = new Map<string, number>();
  for (const episodeData of eliminations) {
    if (episodeData.episodeNumber > episodeNumber) continue;
    for (const [contestantId, placement] of Object.entries(episodeData.placements ?? {})) {
      placements.set(contestantId, placement);
    }
  }
  return placements;
};

const ordinal = (n: number) => {
  const lastTwo = n % 100;
  const suffix = lastTwo >= 11 && lastTwo <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10] ?? "th";
  return `${n}${suffix}`;
};

// "Winner", "2nd", "3rd", "4th", ... ("11th"-"13th" included). A tie
// (tiedCount finalists sharing the placement, e.g. Survivor's co-runners-up)
// spans the places it covers: "2nd/3rd" for two, "3rd–5th" for more. A tie
// for 1st is still "Winner": a Traitors team wins together.
export const formatPlacement = (placement: number, tiedCount = 1) => {
  if (placement === 1) return "Winner";
  if (tiedCount === 2) return `${ordinal(placement)}/${ordinal(placement + 1)}`;
  if (tiedCount > 2) return `${ordinal(placement)}–${ordinal(placement + tiedCount - 1)}`;
  return ordinal(placement);
};

// How many of a season's finalists share this final placement (at least 1).
// Reads the show tree's raw elimination rows; a season without episodes
// (e.g. from the sparse GET /api/shows/:showId) just counts as untied.
export const getPlacementTieCount = (season: Season | null | undefined, placement: number | null | undefined) => {
  if (placement == null) return 1;
  let count = 0;
  for (const episode of season?.episodes ?? []) {
    for (const elimination of (episode.eliminations ?? []) as unknown as { placement?: number | null }[]) {
      if (elimination.placement === placement) count++;
    }
  }
  return Math.max(count, 1);
};

// Medal colours for 1st-3rd; every lower placement shares the purple accent.
export const placementTier = (placement: number) =>
  placement === 1 ? "gold" : placement === 2 ? "silver" : placement === 3 ? "bronze" : "other";

// Moves placed finalists to the top of a column, best placement first, and
// leaves everyone else in their existing order. Shared by the Ranking page
// (buildPastRankingColumn) and the Insights table.
export const placeFinalistsFirst = <T extends string | null>(
  ids: T[],
  placements: Map<string, number>,
  getContestantName: (contestantId: string) => string = () => ""
): T[] => {
  const placed = ids
    .filter((id): id is T & string => id !== null && placements.has(id))
    .sort((a, b) => (placements.get(a)! - placements.get(b)!) || getContestantName(a).localeCompare(getContestantName(b)));
  return [...placed, ...ids.filter((id) => id === null || !placements.has(id))];
};

export interface RankingColumnEntry {
  contestantId: string | null;
  eliminated: boolean;
  // Set for a finalist with a final placement: shown at the top of the
  // column with a medal border instead of greyed out with the eliminations.
  placement?: number;
}

// Builds one ordered column of a past-rankings table for a single episode's ranking:
// non-eliminated contestants first (by submitted position), then eliminated
// contestants appended in elimination order. Row index == rank position.
// All contestant references (ranking entries and elimination ids) are real
// Contestant.id values; resolve to a display name at render time.
export const buildPastRankingColumn = (
  ranking: Ranking,
  episodeNumber: number,
  eliminations: Elimination[],
  seasonContestantIds: string[] = [],
  eligibleContestantIds: string[] = seasonContestantIds,
  getContestantName: (contestantId: string) => string = () => ""
): RankingColumnEntry[] => {
  // Final placements decided at or before this episode (i.e. in the finale).
  const placements = getPlacements(eliminations, episodeNumber);

  // Eliminated contestants are immutable at the bottom of the column: from
  // the episode they go home in for Winner, from the next one for Favorite
  // (getEliminatedThrough). Episode.tsx's live column uses the same threshold.
  // A column with final placements is a results column, not a ranking, so
  // everyone who went home in the finale without a placement (e.g. Survivor's
  // 4th and 5th) is greyed there too, whatever the type.
  const eliminatedThrough = placements.size > 0 ? episodeNumber : getEliminatedThrough(ranking.type, episodeNumber);
  const eliminatedIds = getEliminationOrder(eliminations, eliminatedThrough, getContestantName).reverse();
  const rankedIds = normalizeRankedIds(
    ranking.contestantIds,
    ranking.type,
    getEliminatedInEpisode(eliminations, episodeNumber, getContestantName)
  );

  const active = rankedIds
    .filter((contestantId) => !eliminatedIds.includes(contestantId))
    .map((contestantId) => ({ contestantId, eliminated: false }));

  // Unconditional over eliminatedIds (not filtered by ranking.contestantIds)
  // so a contestant eliminated this episode still renders even if the
  // ranking they were part of happens to be missing them for some
  // unrelated data reason.
  const eliminated = eliminatedIds.map((id) => ({ contestantId: id, eliminated: true }));

  // Some historical rankings are just missing a contestant altogether — not
  // because they were eliminated, but because they weren't included in that
  // particular submission for unrelated reasons. Anyone who was already on
  // the roster as of this episode (eligibleContestantIds — callers exclude
  // contestants added to the season after this episode happened) and isn't
  // otherwise accounted for still isn't eliminated as of this episode (we'd
  // have caught that above), so append them as active rather than dropping
  // them from the grid entirely. A contestant added after the fact is
  // deliberately left out of this step — they still get a blank slot via the
  // padding below, just not an active one.
  const stillUncoveredIds = new Set([
    ...active.map((entry) => entry.contestantId),
    ...eliminated.map((entry) => entry.contestantId),
  ]);
  const unaccountedFor = eligibleContestantIds
    .filter((id) => !stillUncoveredIds.has(id))
    .map((id) => ({ contestantId: id, eliminated: false }));

  // Finalists placed in the finale aren't eliminations: they go above
  // everyone else, ordered by placement, and render in colour. Taken from
  // the placements themselves rather than eliminatedIds, which for Favorite
  // doesn't include the finale's own results yet.
  const placed = placeFinalistsFirst([...placements.keys()], placements, getContestantName)
    .map((id) => ({ contestantId: id, eliminated: false, placement: placements.get(id) }));
  const unplaced = (entries: RankingColumnEntry[]) =>
    entries.filter((entry) => entry.contestantId === null || !placements.has(entry.contestantId));

  const column: RankingColumnEntry[] = [...placed, ...unplaced(active), ...unplaced(eliminated), ...unplaced(unaccountedFor)];

  // Pad/truncate to exactly the season's row count (mirrors
  // InsightsRankingTable's buildRankColumn) so every column contributes the
  // same number of grid cells regardless of any remaining data quirks — a
  // mismatched count is what drifts every later column out of alignment
  // under grid-auto-flow: column.
  if (seasonContestantIds.length > 0) {
    while (column.length < seasonContestantIds.length) {
      column.push({ contestantId: null, eliminated: false });
    }
    column.length = seasonContestantIds.length;
  }

  return column;
};

// Builds an InsightsResponse-shaped object from only a single user's own
// submitted rankings (as opposed to /api/rankings/insights, which averages
// across every user in the season) so the shared ContestantTrendChart /
// InsightsRankingTable components can be fed a "my submissions only" view
// without needing to know the difference.
export const buildOwnInsights = (
  rankings: Ranking[],
  type: RankType,
  seasonId: string,
  // Contestants who went home in a given episode, A-Z, so the user's own
  // rankings get the same normalizeRankedIds treatment as the insights endpoint.
  getLeavingIds: (episodeNumber: number) => string[] = () => []
): InsightsResponse => {
  const episodes = rankings
    .filter((r) => r.episode?.episodeNumber != null)
    .map((r) => ({
      episodeId: r.episodeId,
      episodeNumber: r.episode!.episodeNumber,
      contestantAverages: getRankedPositions(r.contestantIds, type, getLeavingIds(r.episode!.episodeNumber))
        .map(({ contestantId, position }) => ({ contestantId, averagePosition: position })),
      // The Traitors: the user's own team pick, as a one-vote tally.
      ...(r.winningTeam ? { teamVotes: { FAITHFUL: r.winningTeam === "FAITHFUL" ? 1 : 0, TRAITOR: r.winningTeam === "TRAITOR" ? 1 : 0 } } : {}),
    }))
    .sort((a, b) => a.episodeNumber - b.episodeNumber);

  const positionsByContestant = new Map<string, number[]>();
  episodes.forEach((episode) =>
    episode.contestantAverages.forEach(({ contestantId, averagePosition }) => {
      const positions = positionsByContestant.get(contestantId) ?? [];
      positions.push(averagePosition);
      positionsByContestant.set(contestantId, positions);
    })
  );
  const overall = [...positionsByContestant.entries()].map(([contestantId, positions]) => ({
    contestantId,
    overallAveragePosition: positions.reduce((sum, p) => sum + p, 0) / positions.length,
  }));

  return { seasonId, type, episodes, overall };
};

// firstSeasonNumber: the number of the season created along with the show,
// which becomes its current season.
export const addShow = async (show: Partial<Show> & { firstSeasonNumber?: number }) => {
  const response = await apiFetch('/api/shows/add', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      name: show.name,
      network: show.network,
      rankingMode: show.rankingMode
     }),
  });

  if (!response.ok) {
    throw new Error(`Failed to add show: ${response.status}`);
  }

  const showRes = await response.json();

  await addSeason({ showId: showRes.id, seasonNumber: show.firstSeasonNumber ?? 1, contestants: [], makeCurrent: true });
  return showRes;
}

export const deleteShow = async (showId: string) => {
  const response = await apiFetch(`/api/shows/delete/${showId}`, {
    method: 'DELETE',
  });

  if (!response.ok) {
    throw new Error(`Failed to delete show: ${response.status}`);
  }

  const deleteRes = await response.json();
  return deleteRes;
};

export const updateShowRankingMode = async (showId: string, rankingMode: string) => {
  const response = await apiFetch('/api/shows/update', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ showId, rankingMode }),
  });

  if (!response.ok) {
    throw new Error(`Failed to update show: ${response.status}`);
  }

  return response.json();
};

// null removes the logo (the homepage card then shows a coloured letter tile).
export const updateShowDisplayFullName = async (showId: string, displayFullName: boolean) => {
  const response = await apiFetch('/api/shows/update', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ showId, displayFullName }),
  });

  if (!response.ok) {
    throw new Error(`Failed to update show: ${response.status}`);
  }

  return response.json();
};

// The show's default episode length in minutes (see getEpisodeLengthMinutes).
export const updateShowEpisodeLength = async (showId: string, episodeLengthMinutes: number) => {
  const response = await apiFetch('/api/shows/update', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ showId, episodeLengthMinutes }),
  });
  if (!response.ok) {
    throw new Error(`Failed to update show: ${response.status}`);
  }
  return response.json();
};

export const updateShowFormat = async (showId: string, format: ShowFormat) => {
  const response = await apiFetch('/api/shows/update', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ showId, format }),
  });

  if (!response.ok) {
    throw new Error(`Failed to update show: ${response.status}`);
  }

  return response.json();
};

export const updateShowLogo = async (showId: string, logoUrl: string | null) => {
  const response = await apiFetch('/api/shows/update', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ showId, logoUrl }),
  });

  if (!response.ok) {
    throw new Error(`Failed to update show: ${response.status}`);
  }

  return response.json();
};

// A contestant's photo URL: their stored photoUrl, else the old naming
// convention under /uploads/<show-slug>/season_<n>/contestants/.
export const getContestantPhotoUrl = (name: string, photoUrl: string | undefined, season: Season, show?: Show | null) => {
  if (photoUrl) {
    return backendUrl(photoUrl);
  }
  if (!show?.name) {
    return undefined;
  }
  const showFolder = show.name
    .trim()
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  const contestantName = `${name.replace(/\s+/g, '_').replace(/['']/g, '').toLowerCase()}.png`;
  return backendUrl(`/uploads/${showFolder}/season_${season.seasonNumber}/contestants/${contestantName}`);
};

// Uploads a contestant photo to <show-slug>/season_<n>/contestants/ (on R2 in
// production, uploads/ locally) and returns its URL.
export const uploadContestantPhoto = async (image: File, showName: string, seasonNumber: number) => {
  const fd = new FormData();
  // Field order matters: multer only puts fields parsed before the file into
  // req.body.
  fd.append('showName', showName);
  fd.append('seasonNumber', String(seasonNumber));
  fd.append('category', 'contestants');
  fd.append('image', image);

  const response = await apiFetch('/api/images/upload', { method: 'POST', body: fd });
  if (!response.ok) {
    throw new Error(`Failed to upload image: ${response.status}`);
  }
  const data = await response.json();
  // The upload's filename is derived from the contestant's name, so a
  // replacement photo lands at the exact same path as the old one. The ?v=
  // suffix gives it a new URL so <img> tags don't keep showing the
  // browser-cached old image.
  return `${data.file as string}?v=${Date.now()}`;
};

// Uploads a show's logo to <show-slug>/logo/ (on R2 in production, uploads/
// locally) and returns its URL.
export const uploadShowLogo = async (file: File, showName: string) => {
  const ext = (file.name.match(/\.[a-z0-9]+$/i)?.[0] ?? '.png').toLowerCase();
  const fd = new FormData();
  // Field order matters: multer only puts fields parsed before the file into
  // req.body.
  fd.append('showName', showName);
  fd.append('category', 'logo');
  fd.append('image', new File([file], `logo${ext}`, { type: file.type }));

  const response = await apiFetch('/api/images/upload', { method: 'POST', body: fd });
  if (!response.ok) {
    throw new Error(`Failed to upload logo: ${response.status}`);
  }
  const data = await response.json();
  // Every logo for a show is saved as logo.<ext>, so a replacement usually
  // lands at the same path as the old one. The ?v= suffix gives it a new URL
  // so browsers don't keep showing the cached old image.
  return `${data.file as string}?v=${Date.now()}`;
};

// makeCurrent: also make it the show's current season (a show's first
// season always becomes current, whatever this says).
export const addSeason = async (season: Partial<Season> & { makeCurrent?: boolean }) => {
  const seasonRes = await apiFetch('/api/shows/addSeason', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ showId: season.showId, seasonNumber: season.seasonNumber, cast: season.contestants, makeCurrent: season.makeCurrent, premiereDate: season.premiereDate}),
  });
  if (!seasonRes.ok) {
    const msg = await seasonRes.text().catch(() => 'Failed to add season');
    throw new Error(msg);
  }
  const seasonData = await seasonRes.json();
  return seasonData;
};

export const updateSeasonPremiereDate = async (seasonId: string, premiereDate: string | null) => {
  const response = await apiFetch('/api/shows/updateSeason', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ seasonId, premiereDate }),
  });

  if (!response.ok) {
    throw new Error(`Failed to update season: ${response.status}`);
  }

  return response.json();
};

export const updateSeasonEndDate = async (seasonId: string, endDate: string | null) => {
  const response = await apiFetch('/api/shows/updateSeason', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ seasonId, endDate }),
  });

  if (!response.ok) {
    throw new Error(`Failed to update season end date: ${response.status}`);
  }

  return response.json();
};

export const updateSeasonStartDate = async (seasonId: string, startDate: string | null) => {
  const response = await apiFetch('/api/shows/updateSeason', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ seasonId, startDate }),
  });

  if (!response.ok) {
    throw new Error(`Failed to update season start date: ${response.status}`);
  }

  return response.json();
};

export const deleteSeason = async (seasonId: string) => {
  const deleteRes = await apiFetch(`/api/shows/deleteSeason/${seasonId}`, {
    method: 'DELETE',
  });
  if (!deleteRes.ok) {
    const msg = await deleteRes.text().catch(() => 'Failed to delete season');
    throw new Error(msg);
  }
  const deleteData = await deleteRes.json();
  return deleteData;
};

export const getShows = async () => {
  const showsRes = await apiFetch('/api/shows/');
  if (!showsRes.ok) throw new Error('Failed to fetch shows');
  const showsData = await showsRes.json();
  return showsData;
};

export const getShow = async (showId: string) => {
  const showRes = await apiFetch(`/api/shows/${showId}`);
  if (!showRes.ok) throw new Error('Failed to fetch show');
  const showData = await showRes.json();
  return showData;
};

export const getContestantsBySeason = async (seasonId: string) => {
  const contestantsRes = await apiFetch(`/api/contestants/bySeason/${seasonId}`);
  if (!contestantsRes.ok) throw new Error('Failed to fetch contestants');
  const contestantsData = await contestantsRes.json();
  return contestantsData;
};

export const getContestantsByShow = async (showId: string) => {
  const contestantsRes = await apiFetch(`/api/contestants/byShow/${showId}`);
  if (!contestantsRes.ok) throw new Error('Failed to fetch contestants');
  const contestantsData = await contestantsRes.json();
  return contestantsData;
};

export const getSeasons = async (showId: string) => {
  const seasonsRes = await apiFetch(`/api/shows/${showId}`);
  if (!seasonsRes.ok) throw new Error('Failed to fetch seasons');
  const seasonsData = await seasonsRes.json();
  return seasonsData.seasons;
};

export const getCurrentSeason = async (showId: string) => {
  const seasonRes = await apiFetch(`/api/shows/current/${showId}`);
  if (!seasonRes.ok) throw new Error('Failed to fetch current season');
  const seasonData = await seasonRes.json();
  return seasonData;
};

export const changeCurrentSeason = async (showId: string, newSeasonId: string) => {
  const changeRes = await apiFetch('/api/shows/changeCurrentSeason', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ showId, newSeasonId }),
  });
  if (!changeRes.ok) {
    const msg = await changeRes.text().catch(() => 'Failed to change current season');
    throw new Error(msg);
  }
  const changeData = await changeRes.json();
  return changeData;
};

export const addContestant = async (contestant: Partial<Contestant>) => {
  const contestantRes = await apiFetch('/api/contestants/add', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ name: contestant.name, seasonId: contestant.seasonId, photoUrl: contestant.photoUrl, firstNameHasSpace: contestant.firstNameHasSpace, nickname: contestant.nickname }),
  });
  if (!contestantRes.ok) {
    const msg = await contestantRes.text().catch(() => 'Failed to add contestant');
    throw new Error(msg);
  }
  const contestantData = await contestantRes.json();
  return contestantData;
};

export const updateContestant = async (contestantId: string, changes: { name?: string; photoUrl?: string; firstNameHasSpace?: boolean; nickname?: string | null; team?: Team | null; recruitedEpisodeId?: string | null }) => {
  const updateRes = await apiFetch(`/api/contestants/${contestantId}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(changes),
  });
  if (!updateRes.ok) {
    const msg = await updateRes.text().catch(() => 'Failed to update contestant');
    throw new Error(msg);
  }
  const updateData = await updateRes.json();
  return updateData;
};

// Label shown on a contestant's icon: their first name, which is the first
// word of their full name, or the first two words when the admin has marked
// the first name as containing a space (e.g. "Thien An Nguyen" → "THIEN AN").
// A contestant's first name: their nickname if they have one, else the
// first word of their name, or the first two when firstNameHasSpace is set
// (e.g. "Thien An Nguyen").
export const getFirstName = (name: string, firstNameHasSpace?: boolean, nickname?: string | null) =>
  nickname?.trim() || name.trim().split(/\s+/).slice(0, firstNameHasSpace ? 2 : 1).join(' ');

export const getIconLabel = (name: string, firstNameHasSpace?: boolean, nickname?: string | null) =>
  getFirstName(name, firstNameHasSpace, nickname).toUpperCase();

// How the Predictions page names a contestant: their full name on shows with
// Show.displayFullName (e.g. drag names), otherwise their first name.
export const getPredictionName = (
  contestant: Pick<Contestant, "name" | "firstNameHasSpace" | "nickname">,
  show?: Pick<Show, "displayFullName"> | null
) =>
  show?.displayFullName
    ? contestant.name.trim()
    : getFirstName(contestant.name, contestant.firstNameHasSpace, contestant.nickname);

export const deleteContestant = async (contestantId: string) => {
  const deleteRes = await apiFetch(`/api/contestants/delete/${contestantId}`, {
    method: 'DELETE',
  });
  if (!deleteRes.ok) {
    const msg = await deleteRes.text().catch(() => 'Failed to delete contestant');
    throw new Error(msg);
  }
  const deleteData = await deleteRes.json();
  return deleteData;
};

export const deleteManyEliminations = async (eliminations:any[]) => {
  const deleteRes = await apiFetch(`/api/eliminations/deleteMany`, {
    method: 'DELETE',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(eliminations),
  });
  if (!deleteRes.ok) {
    const msg = await deleteRes.text().catch(() => 'Failed to delete eliminations');
    throw new Error(msg);
  }
  const deleteData = await deleteRes.json();
  return deleteData;
};

// The Traitors: which team a contestant was on as of an episode. A recruited
// Faithful (team TRAITOR + recruitedEpisodeId) counts as a Traitor from their
// recruitment episode on. Null when no team is set (or not a Traitors show).
export const getTeamAsOf = (
  contestant: Pick<Contestant, "team" | "recruitedEpisodeId">,
  episodeNumber: number,
  season: Pick<Season, "episodes">
): Team | null => {
  if (!contestant.team) return null;
  if (contestant.team === "FAITHFUL" || !contestant.recruitedEpisodeId) return contestant.team;
  const recruitedIn = season.episodes?.find((e) => e.id === contestant.recruitedEpisodeId)?.episodeNumber;
  // Unknown recruitment episode (e.g. deleted): treat as a Traitor throughout.
  if (recruitedIn === undefined) return "TRAITOR";
  return episodeNumber >= recruitedIn ? "TRAITOR" : "FAITHFUL";
};

// The Traitors' Winner ranking groups players by team. For grouping, a
// contestant with no team set counts as a Faithful (episode 1 reveals every
// Traitor, so admins only mark those), unlike getTeamAsOf's "null = not
// revealed yet". Duplicated by hand in backend/src/utils/traitorsWinner.ts.
export const getWinnerGroupTeam = (
  contestant: Pick<Contestant, "team" | "recruitedEpisodeId">,
  episodeNumber: number,
  season: Pick<Season, "episodes">
): Team => getTeamAsOf(contestant, episodeNumber, season) ?? "FAITHFUL";

// Splits ids into the two teams as of an episode, each keeping its relative
// order: the Traitors and Faithfuls cards of the Winner ranking.
export const splitByWinnerTeam = (
  ids: string[],
  episodeNumber: number,
  season: Pick<Season, "episodes" | "contestants">
): Record<Team, string[]> => {
  const byId = new Map(season.contestants.map((c) => [c.id, c]));
  const groups: Record<Team, string[]> = { FAITHFUL: [], TRAITOR: [] };
  for (const id of ids) {
    const c = byId.get(id);
    groups[c ? getWinnerGroupTeam(c, episodeNumber, season) : "FAITHFUL"].push(id);
  }
  return groups;
};

// The same split, or null when only one team is among them: then there's no
// winning-team pick (the server agrees: see checkWinningTeam). `ids` should
// be everyone still in, as the server counts.
export const getWinnerTeamGroups = (
  ids: string[],
  episodeNumber: number,
  season: Pick<Season, "episodes" | "contestants">
): Record<Team, string[]> | null => {
  const groups = splitByWinnerTeam(ids, episodeNumber, season);
  return groups.FAITHFUL.length > 0 && groups.TRAITOR.length > 0 ? groups : null;
};

// A datetime-local input's value ("YYYY-MM-DDTHH:mm", no time zone) for an
// ISO instant, in the admin's local time zone. `new Date(value)` turns the
// input's value back into the instant. Empty for a missing/invalid date.
export const isoToDateTimeLocal = (value?: string | null): string => {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
