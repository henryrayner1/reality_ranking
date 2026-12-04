import { useEffect, useMemo, useState } from "react";
import { useSelector } from "react-redux";
import { useNavigate, useParams } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import ShowSelect from "../../ShowSelect/ShowSelect";
import PageLoading from "../../PageLoading/PageLoading";
import EliminationPicker from "../EliminationPicker/EliminationPicker";
import FinalePredictor from "../FinalePredictor/FinalePredictor";
import TeamPredictor from "../TeamPredictor/TeamPredictor";
import PredictionHistory from "../PredictionHistory/PredictionHistory";
import { predictionsQueryKey, usePredictions, useShows, useShowTree } from "../../../hooks/queries";
import { slugifyShowName } from "../../../utils/slug";
import { getPredictionName, savePrediction } from "../../../utils/util";
import { formatDuration, getFirstAirMs, isSeasonEnded, getCurrentSeason } from "../../../utils/episodeRankability";
import {
  getHistoryEpisodes,
  getNextPredictableEpisode,
  getPreSeasonEpisode,
  isTraitorPicksOpen,
  getRemainingContestantIds,
  getSeasonEliminations,
  getMurderableIds,
  getUpcomingPredictionOpening,
} from "../../../utils/predictions";
import { ShowFormats, type Prediction, type Team } from "../../../utils/Constants";
import type { RootState } from "../../../redux/store";
import "./Predictions.css";

// Re-renders every 30s so the "locks in" countdown moves and the open
// episode switches over once it airs.
const useNow = (intervalMs = 30_000) => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
};

const Predictions = () => {
  const { showSlug } = useParams<{ showSlug: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const user = useSelector((state: RootState) => state.user.value);
  const now = useNow();

  const { data: shows = [] } = useShows();
  const showId = shows.find((s) => slugifyShowName(s.name) === showSlug)?.id;
  const showTree = useShowTree(showId);
  const currShow = showTree.data;
  // Derived in render (current season, else the latest) so switching shows
  // never renders a frame with the previous show's season.
  const currSeason = getCurrentSeason(currShow);

  const predictionsQuery = usePredictions(currSeason?.id, user?.id);
  const predictionsByEpisode = useMemo(
    () => new Map<string, Prediction>((predictionsQuery.data ?? []).map((p) => [p.episodeId, p])),
    [predictionsQuery.data]
  );

  const save = useMutation({
    mutationFn: ({ episodeId, contestantIds, team, murderIds }: { episodeId: string; contestantIds: string[]; team?: Team; murderIds?: string[] }) =>
      team
        ? savePrediction(episodeId, contestantIds, team)
        : murderIds?.length
          ? savePrediction(episodeId, contestantIds, undefined, murderIds)
          : savePrediction(episodeId, contestantIds),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: predictionsQueryKey(currSeason?.id, user?.id) }),
  });

  const isDaily = currShow?.rankingMode === "DAILY";
  const nextEpisode = currSeason && !isDaily ? getNextPredictableEpisode(currSeason, currShow?.rankingMode, now, currShow?.format, currShow) : null;
  const remaining = useMemo(() => {
    if (!currSeason || !nextEpisode) return [];
    const ids = new Set(
      getRemainingContestantIds(
        currSeason.contestants.map((c) => c.id),
        getSeasonEliminations(currSeason),
        nextEpisode.episodeNumber
      )
    );
    // Alphabetical by the name the page shows (first name / nickname, or
    // full name on displayFullName shows): the picker grid's order and the
    // finale editor's starting order before anything is saved.
    return currSeason.contestants
      .filter((c) => ids.has(c.id))
      .sort((a, b) => getPredictionName(a, currShow).localeCompare(getPredictionName(b, currShow), undefined, { sensitivity: "base" }));
  }, [currSeason, currShow, nextEpisode]);
  const saved = nextEpisode ? predictionsByEpisode.get(nextEpisode.id) : undefined;
  // The Traitors' pre-season "Who will be the Traitors?" picks, while open. It's
  // its own card above the next episode's: episode 1 is open at the same
  // time, and one card would leave no way to predict it.
  const preSeasonEpisode = currSeason ? getPreSeasonEpisode(currSeason) : null;
  const traitorPicksOpen = !!currSeason && !!preSeasonEpisode && isTraitorPicksOpen(preSeasonEpisode, currSeason, currShow, now);
  const preSeasonSaved = preSeasonEpisode ? predictionsByEpisode.get(preSeasonEpisode.id) : undefined;

  const topBar = (
    <div className="predictions-top-bar">
      <ShowSelect
        shows={shows}
        currShowId={showId}
        onSelectShow={(id) => {
          const show = shows.find((s) => s.id === id);
          if (show) navigate(`/predictions/${slugifyShowName(show.name)}`);
        }}
      />
      {currShow && currSeason && <h2 className="predictions-season">Season {currSeason.seasonNumber}</h2>}
    </div>
  );

  const renderTraitorPicks = () => {
    if (!currSeason || !preSeasonEpisode) return null;
    const heading = (
      <div className="prediction-card-header">
        {/* Episode 1 reveals the Traitors, so the picks are its prediction. */}
        <h2>Episode 1: Who will be the Traitors?</h2>
        <span className="prediction-locks">Locks in {formatDuration(getFirstAirMs(currSeason) - now)}</span>
      </div>
    );
    if (!user) return <>{heading}<p className="prediction-placeholder">Log in to make predictions.</p></>;
    if (predictionsQuery.isError) {
      return <>{heading}<p className="prediction-placeholder">Couldn't load your predictions. Try refreshing the page.</p></>;
    }
    const contestants = [...currSeason.contestants].sort((a, b) =>
      getPredictionName(a, currShow).localeCompare(getPredictionName(b, currShow), undefined, { sensitivity: "base" })
    );
    return (
      <>
        {heading}
        <EliminationPicker
          key={`${preSeasonEpisode.id}:${preSeasonSaved?.updatedAt ?? "new"}`}
          variant="traitors"
          contestants={contestants}
          count={preSeasonEpisode.eliminationCount ?? 1}
          initialPicks={preSeasonSaved?.contestantIds ?? []}
          season={currSeason}
          show={currShow ?? undefined}
          hasSaved={!!preSeasonSaved}
          isSaving={save.isPending && save.variables?.episodeId === preSeasonEpisode.id}
          error={save.isError && save.variables?.episodeId === preSeasonEpisode.id ? (save.error as Error).message : null}
          onSubmit={(contestantIds) => save.mutate({ episodeId: preSeasonEpisode.id, contestantIds })}
        />
      </>
    );
  };

  const renderNext = () => {
    if (!currSeason) return <p className="prediction-placeholder">This show has no seasons yet.</p>;
    if (currSeason.contestants.length === 0)
      return <p className="prediction-placeholder">No contestants have been added to this season yet.</p>;
    if (isSeasonEnded(currSeason, now)) return <p className="prediction-placeholder">This season has ended. Predictions are closed.</p>;
    if (!nextEpisode && currShow?.format === ShowFormats.TRAITORS && now < getFirstAirMs(currSeason))
      return <p className="prediction-placeholder">Episode predictions open once the first episode airs.{traitorPicksOpen ? " Until then, predict who the Traitors are above." : ""}</p>;
    if (!nextEpisode) {
      // An episode is on air: the next one's prediction opens when it ends.
      const upcoming = getUpcomingPredictionOpening(currSeason, currShow?.rankingMode, now, currShow?.format, currShow);
      if (upcoming) {
        const label = upcoming.episode.isFinale ? "the finale" : `episode ${upcoming.episode.episodeNumber}`;
        return <p className="prediction-placeholder">Predictions for {label} open when the current episode ends, in {formatDuration(upcoming.opensAt - now)}.</p>;
      }
      return <p className="prediction-placeholder">The next episode hasn't been scheduled yet. Check back once it has an air date.</p>;
    }

    const airMs = new Date(nextEpisode.airDate as string).getTime();
    const heading = (
      <div className="prediction-card-header">
        <h2>{nextEpisode.isFinale ? "Finale" : `Episode ${nextEpisode.episodeNumber}`}</h2>
        <span className="prediction-locks">Locks in {formatDuration(airMs - now)}</span>
      </div>
    );

    if (!user) {
      return <>{heading}<p className="prediction-placeholder">Log in to make predictions.</p></>;
    }
    if (predictionsQuery.isError) {
      return <>{heading}<p className="prediction-placeholder">Couldn't load your predictions. Try refreshing the page.</p></>;
    }

    const shared = {
      contestants: remaining,
      season: currSeason,
      show: currShow ?? undefined,
      hasSaved: !!saved,
      // The pre-season card shares the mutation, so only show its state here
      // when it's this episode's save.
      isSaving: save.isPending && save.variables?.episodeId === nextEpisode.id,
      error: save.isError && save.variables?.episodeId === nextEpisode.id ? (save.error as Error).message : null,
      onSubmit: (contestantIds: string[]) => save.mutate({ episodeId: nextEpisode.id, contestantIds }),
    };
    // Keyed on the saved prediction so a successful save re-seeds the form.
    const key = `${nextEpisode.id}:${saved?.updatedAt ?? "new"}`;
    // The Traitors' finale: pick the winning team rather than an order. A
    // placement order saved before the show became a Traitors show doesn't
    // count as a team pick.
    if (nextEpisode.isFinale && currShow?.format === ShowFormats.TRAITORS) {
      return (
        <>
          {heading}
          <TeamPredictor
            key={key}
            {...shared}
            hasSaved={!!saved?.team}
            episodeNumber={nextEpisode.episodeNumber}
            initialTeam={saved?.team ?? null}
            onSubmit={(team) => save.mutate({ episodeId: nextEpisode.id, contestantIds: [], team })}
          />
        </>
      );
    }
    return (
      <>
        {heading}
        {nextEpisode.isFinale
          ? <FinalePredictor key={key} {...shared} initialOrder={saved?.contestantIds ?? []} />
          : <EliminationPicker
              key={key}
              {...shared}
              count={nextEpisode.eliminationCount ?? 1}
              initialPicks={saved?.contestantIds ?? []}
              // The Traitors: murders and banishments are picked separately.
              murderCount={currShow?.format === ShowFormats.TRAITORS ? (nextEpisode.murderCount ?? 0) : 0}
              initialMurderIds={saved?.murderIds ?? []}
              murderableIds={currShow?.format === ShowFormats.TRAITORS ? getMurderableIds(remaining, nextEpisode.episodeNumber, currSeason) : undefined}
              onSubmit={(contestantIds, murderIds) => save.mutate({ episodeId: nextEpisode.id, contestantIds, murderIds })}
            />}
      </>
    );
  };

  // Until the show list arrives (a cold-starting backend can take a while),
  // show the same full-page loading circle as Ranking and Insights instead
  // of an empty show dropdown. It also waits for the user's predictions, so
  // the one circle stays put until the picker and both cards can appear
  // together: the next-episode card is a short summary or a full picker
  // depending on them, and a second circle under the show picker used to
  // flash in a different spot just before they loaded. Every hook is above
  // this return.
  if (showTree.isLoading || predictionsQuery.isLoading) {
    return (
      <div>
        <h1 className="font-bold text-gray-800 page-header">Predictions</h1>
        <PageLoading fullPage />
      </div>
    );
  }

  let body;
  if (!showSlug || (!showId && shows.length > 0)) {
    body = <p className="prediction-placeholder">Please select a show.</p>;
  } else if (!currShow) {
    body = <PageLoading fullPage />;
  } else if (isDaily) {
    body = <p className="prediction-placeholder">Predictions aren't available for daily shows yet.</p>;
  } else {
    body = (
      <>
        {traitorPicksOpen && <section className="prediction-card">{renderTraitorPicks()}</section>}
        <section className="prediction-card">{renderNext()}</section>
        {currSeason && (
          <section className="prediction-card prediction-history-card">
            <h2 className="prediction-section-title">Past episodes</h2>
            <PredictionHistory
              episodes={getHistoryEpisodes(currSeason, currShow, now)}
              predictionsByEpisode={predictionsByEpisode}
              season={currSeason}
              show={currShow ?? undefined}
              loggedIn={!!user}
              predictionsError={predictionsQuery.isError}
            />
          </section>
        )}
      </>
    );
  }

  return (
    <div>
      <h1 className="font-bold text-gray-800 page-header">Predictions</h1>
      <main className="predictions-main">
        {topBar}
        {body}
      </main>
    </div>
  );
};

export default Predictions;
