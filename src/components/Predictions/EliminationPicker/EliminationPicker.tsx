import { useState } from "react";
import ContestantPhoto from "../../ContestantPhoto/ContestantPhoto";
import type { Contestant, Season, Show } from "../../../utils/Constants";
import { formatNameList } from "../../../utils/predictions";
import { getPredictionName } from "../../../utils/util";
import ContestantChip from "../ContestantChip/ContestantChip";

interface EliminationPickerProps {
  contestants: Contestant[];
  // How many contestants leave this episode; exactly this many must be picked.
  count: number;
  initialPicks: string[];
  season: Season;
  show?: Show;
  hasSaved: boolean;
  isSaving: boolean;
  error?: string | null;
  // The Traitors: murderIds are the murder picks out of contestantIds.
  onSubmit: (contestantIds: string[], murderIds?: string[]) => void;
  // The Traitors: how many of `count` are murders (the rest banishments).
  // When above 0 the picker has two sections, one per kind.
  murderCount?: number;
  initialMurderIds?: string[];
  // Who can be picked to be murdered (Faithfuls only, see getMurderableIds).
  // Everyone when omitted.
  murderableIds?: Set<string>;
  // "traitors": The Traitors' pre-season picks (who the Traitors are) rather
  // than who goes home. Only the wording changes.
  variant?: "elimination" | "traitors";
}

// Click contestants to pick who goes home. With a single pick, clicking
// another contestant swaps the pick; with several, extra clicks past the
// limit are ignored until one is deselected. Once a prediction is saved it
// shows as a summary, and "Update Prediction" reopens the picker. The page
// remounts this component after a save, so it drops back to the summary.
const EliminationPicker = ({ contestants, count, initialPicks, season, show, hasSaved, isSaving, error, onSubmit, variant = "elimination", murderCount = 0, initialMurderIds = [], murderableIds }: EliminationPickerProps) => {
  const traitors = variant === "traitors";
  const typed = variant === "elimination" && murderCount > 0;
  const banishCount = Math.max(0, count - murderCount);
  // A saved pick can belong to someone who has since left: the page moves on
  // to the next episode as soon as one airs, but the nightly sync only logs
  // its elimination later, so that contestant is still pickable for a while.
  // Drop them from the editable picks (they aren't in the grid, so they'd
  // otherwise fill a slot that can't be cleared), but still name them below.
  const remainingIds = new Set(contestants.map((c) => c.id));
  const initialMurders = initialMurderIds.filter((id) => initialPicks.includes(id));
  // In the typed (murder/banish) picker, `picks` holds the banishment picks
  // and `murders` the murder picks; otherwise `picks` is everything.
  const [picks, setPicks] = useState<string[]>(() =>
    initialPicks.filter((id) => remainingIds.has(id) && !(typed && initialMurders.includes(id)))
  );
  // A saved murder pick who has since been marked a Traitor can't stay one.
  const canBeMurdered = (id: string) => !murderableIds || murderableIds.has(id);
  const [murders, setMurders] = useState<string[]>(() => initialMurders.filter((id) => remainingIds.has(id) && canBeMurdered(id)));
  const [editing, setEditing] = useState(!hasSaved);

  const toggleIn = (setList: (fn: (prev: string[]) => string[]) => void, limit: number) => (id: string) => {
    setList((prev) => {
      if (prev.includes(id)) return prev.filter((p) => p !== id);
      if (limit === 1) return [id];
      if (prev.length >= limit) return prev;
      return [...prev, id];
    });
  };
  const toggle = toggleIn(setPicks, typed ? banishCount : count);
  const toggleMurder = toggleIn(setMurders, murderCount);

  const allPicks = typed ? [...murders, ...picks] : picks;
  const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));
  const unchanged = hasSaved && sameSet(allPicks, initialPicks) && (!typed || sameSet(murders, initialMurders));
  const complete = typed ? murders.length === murderCount && picks.length === banishCount : picks.length === count;
  const canSubmit = complete && !isSaving && !unchanged;
  const errorMsg = error && <p className="prediction-error" role="alert">{error}</p>;

  if (!editing) {
    const picked = initialPicks
      .map((id) => contestants.find((c) => c.id === id) ?? season.contestants.find((c) => c.id === id))
      .filter((c): c is Contestant => !!c);
    const departed = picked.filter((c) => !remainingIds.has(c.id));
    return (
      <div className="prediction-picker">
        <div className="prediction-summary">
          <div className="prediction-summary-photos">
            {picked.map((c) => (
              <ContestantPhoto key={c.id} name={c.name} photoUrl={c.photoUrl} season={season} show={show} className="prediction-summary-photo" />
            ))}
          </div>
          <p className="prediction-summary-text">
            {typed ? (() => {
              const names = (list: Contestant[]) => <strong>{formatNameList(list.map((c) => getPredictionName(c, show)))}</strong>;
              const murdered = picked.filter((c) => initialMurders.includes(c.id));
              const banished = picked.filter((c) => !initialMurders.includes(c.id));
              return <>
                You have predicted {murdered.length > 0 && <>{names(murdered)} will be murdered</>}
                {murdered.length > 0 && banished.length > 0 && " and "}
                {banished.length > 0 && <>{names(banished)} will be banished</>}.
              </>;
            })() : <>
              You have predicted <strong>{formatNameList(picked.map((c) => getPredictionName(c, show)))}</strong>{" "}
              {traitors ? (picked.length === 1 ? "is a Traitor." : "will be the Traitors.") : "will go home this episode."}
            </>}
          </p>
        </div>
        {departed.length > 0 && (
          <p className="prediction-notice" role="note">
            {formatNameList(departed.map((c) => getPredictionName(c, show)))} {departed.length === 1 ? "has" : "have"} already left the competition, so this prediction can't come true. Update your prediction to pick someone still in.
          </p>
        )}
        <div className="prediction-actions">
          <button type="button" className="prediction-submit" onClick={() => setEditing(true)}>Update Prediction</button>
        </div>
        {errorMsg}
      </div>
    );
  }

  const grid = (label: string, selectedIds: string[], onToggle: (id: string) => void, takenIds: string[] = [], options: Contestant[] = contestants) => (
    <div className="prediction-grid" role="group" aria-label={label}>
      {options.map((c) => {
        const selected = selectedIds.includes(c.id);
        // Picked in the other section: can't be murdered and banished.
        const taken = takenIds.includes(c.id);
        return (
          <button
            key={c.id}
            type="button"
            className={`prediction-chip prediction-option${selected ? " prediction-option-selected" : ""}${taken ? " prediction-option-taken" : ""}`}
            aria-pressed={selected}
            aria-label={c.name}
            disabled={taken}
            onClick={() => onToggle(c.id)}
          >
            <ContestantChip contestant={c} season={season} show={show} />
          </button>
        );
      })}
    </div>
  );

  const actions = (
    <>
      <div className="prediction-actions">
        <button type="button" className="prediction-submit" disabled={!canSubmit} onClick={() => (typed ? onSubmit(allPicks, murders) : onSubmit(picks))}>
          {isSaving ? "Saving..." : hasSaved ? "Save Prediction" : "Submit Prediction"}
        </button>
        {hasSaved && (
          <button
            type="button"
            className="prediction-cancel"
            disabled={isSaving}
            onClick={() => {
              setPicks(initialPicks.filter((id) => !(typed && initialMurders.includes(id))));
              setMurders(initialMurders.filter(canBeMurdered));
              setEditing(false);
            }}
          >
            Cancel
          </button>
        )}
      </div>
      {errorMsg}
    </>
  );

  if (typed) {
    const section = (title: string, n: number, picked: string[]) => (
      <p className="prediction-instructions prediction-section-heading">
        {title} {n === 1 ? "Pick one contestant." : `Pick ${n}.`}
        {n > 1 && <span className="prediction-pick-count"> ({picked.length}/{n})</span>}
      </p>
    );
    return (
      <div className="prediction-picker">
        {section("Who will be murdered?", murderCount, murders)}
        {grid("Murder picks", murders, toggleMurder, picks, contestants.filter((c) => canBeMurdered(c.id)))}
        {banishCount > 0 && <>
          {section("Who will be banished?", banishCount, picks)}
          {grid("Banishment picks", picks, toggle, murders)}
        </>}
        {actions}
      </div>
    );
  }

  return (
    <div className="prediction-picker">
      <p className="prediction-instructions">
        {traitors
          ? count === 1 ? "Who's the Traitor? Pick one contestant." : `Who will be the Traitors? Pick the ${count} contestants you think they are.`
          : count === 1 ? "Who's going home? Pick one contestant." : `${count} contestants are going home. Pick ${count}.`}
        {count > 1 && <span className="prediction-pick-count"> ({picks.length}/{count})</span>}
      </p>
      {grid("Contestants", picks, toggle)}
      {actions}
    </div>
  );
};

export default EliminationPicker;
