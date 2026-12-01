import { useMutation, useQueryClient } from "@tanstack/react-query";
import { addSeason, changeCurrentSeason, deleteSeason, updateSeasonEndDate, updateSeasonPremiereDate, updateSeasonStartDate } from "../../../utils/util";
import { useNavigate } from "react-router-dom";
import { useEffect, useState } from "react";
import { RankingModes, type Season } from "../../../utils/Constants";
import * as AdminUI from "../../../utils/AdminComponents";
import { showsQueryKey, useSeasons, useShows } from "../../../hooks/queries";
import { dayKeyToEasternMidnightMs, getFirstAirMs, isPreSeasonOpen, isSeasonEnded } from "../../../utils/episodeRankability";
import { slugifyShowName } from "../../../utils/slug";

// Premiere date is stored/edited as a plain "YYYY-MM-DD" date-input value but
// persisted as an Eastern-midnight ISO timestamp — not UTC midnight — so it
// compares cleanly against getTodayDayKey's Eastern calendar-day convention
// (see episodeRankability.ts). Eastern is always behind UTC, so the UTC date
// portion of that timestamp still matches the picked date, which is why
// isoToDateInput can stay a simple slice.
const dateInputToIso = (value: string): string => new Date(dayKeyToEasternMidnightMs(value)).toISOString();
const isoToDateInput = (value?: string | null): string => value ? value.slice(0, 10) : '';

// End date + time is entered in the admin's local time zone (same convention
// as AdminEpisodes' air date/time inputs) via a datetime-local input, whose
// value is a zone-less "YYYY-MM-DDTHH:mm" string — stored as a real ISO
// instant.
const isoToDateTimeLocal = (value?: string | null): string => {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const formatEndDate = (value: string): string =>
  new Date(value).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });

interface AdminSeasonsProps {
  showId: string;
  seasonId?: string;
}

const AdminSeasons = ({ showId, seasonId }: AdminSeasonsProps) => {

  const navigate = useNavigate();
  const qc = useQueryClient()
  const [form, setForm] = useState<Partial<Season> & { premiereDateInput?: string }>({})
  const [adding, setAdding] = useState(false)
  // null = follow the default: a new season becomes current when its number
  // is higher than every existing one (the usual "next season" case), but
  // not when backfilling an older season.
  const [makeCurrent, setMakeCurrent] = useState<boolean | null>(null)
  const { data: shows = [] } = useShows()
  const currShow = shows.find(s => s.id === showId);
  const { data: seasons = [] } = useSeasons(showId)
  const currSeason = seasons.find(s => s.id === seasonId);
  const isCurrent = (s: Season) => s.id === currShow?.currentSeasonId;
  const sortedSeasons = [...seasons].sort((a, b) => a.seasonNumber - b.seasonNumber);
  const showPath = currShow ? `/admin/${slugifyShowName(currShow.name)}` : '/admin';

  const closeAdd = () => { setAdding(false); setForm({}); setMakeCurrent(null); };
  const highestSeasonNumber = sortedSeasons.length ? sortedSeasons[sortedSeasons.length - 1].seasonNumber : 0;
  const newSeasonIsCurrent = makeCurrent ?? (form.seasonNumber ?? 0) > highestSeasonNumber;

  const create = useMutation({
    mutationFn: addSeason,
    onSuccess: (_data, variables) => {
      qc.invalidateQueries({ queryKey: showsQueryKey() });
      closeAdd();
      if (variables.seasonNumber) navigate(`${showPath}/${variables.seasonNumber}`);
    }
  })
  const remove = useMutation({
    // If this was the current season, the backend moves the show to its
    // highest-numbered remaining season.
    mutationFn: (seasonId: string) => deleteSeason(seasonId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: showsQueryKey() });
      // Drop the season number from the URL so the page falls back to the
      // show's (possibly just-repointed) current season.
      navigate(showPath);
    }
  });
  const setCurrent = useMutation({
    mutationFn: (season: Season) => changeCurrentSeason(showId, season.id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: showsQueryKey() });
    }
  });

  // Held locally and saved explicitly (not on every change) — a
  // datetime-local input fires onChange while the admin is still typing.
  const [endInput, setEndInput] = useState(isoToDateTimeLocal(currSeason?.endDate));
  useEffect(() => {
    setEndInput(isoToDateTimeLocal(currSeason?.endDate));
  }, [currSeason?.id, currSeason?.endDate]);
  const updateEndDate = useMutation({
    mutationFn: ({ seasonId, endDate }: { seasonId: string; endDate: string | null }) => updateSeasonEndDate(seasonId, endDate),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: showsQueryKey() });
    }
  });

  // Pre-season opening time: same local-input-then-explicit-save pattern as
  // the end date above.
  const [startInput, setStartInput] = useState(isoToDateTimeLocal(currSeason?.startDate));
  useEffect(() => {
    setStartInput(isoToDateTimeLocal(currSeason?.startDate));
  }, [currSeason?.id, currSeason?.startDate]);
  const updateStartDate = useMutation({
    mutationFn: ({ seasonId, startDate }: { seasonId: string; startDate: string | null }) => updateSeasonStartDate(seasonId, startDate),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: showsQueryKey() });
    }
  });

  const updatePremiereDate = useMutation({
    mutationFn: ({ seasonId, premiereDate }: { seasonId: string; premiereDate: string | null }) => updateSeasonPremiereDate(seasonId, premiereDate),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: showsQueryKey() });
    }
  });

  const isDaily = currShow?.rankingMode === RankingModes.DAILY;

  return (
    <div className="admin-picker-row">
      <div className="admin-picker-field">
        <span className="admin-picker-label">Season</span>
        <AdminUI.Select
          aria-label="Season"
          value={seasonId ?? ''}
          onChange={e => {
            const season = seasons.find(s => s.id === e.target.value);
            if (season) navigate(`${showPath}/${season.seasonNumber}`);
          }}
        >
          {!currSeason && <option value="">Select a season...</option>}
          {sortedSeasons.map(s => <option key={s.id} value={s.id}>Season {s.seasonNumber}{isSeasonEnded(s) ? ' (ended)' : isCurrent(s) ? ' (airing)' : ''}</option>)}
        </AdminUI.Select>
        <AdminUI.SecondaryButton onClick={() => setAdding(true)}>+ New season</AdminUI.SecondaryButton>
      </div>
      {currSeason && (
        <div className="admin-picker-actions">
          {isSeasonEnded(currSeason)
            ? <AdminUI.Badge label="Ended" variant="red" />
            : <AdminUI.Badge label={isCurrent(currSeason) ? 'Airing' : 'Complete'} variant={isCurrent(currSeason) ? 'purple' : 'green'} />}
          {!isCurrent(currSeason) && (
            <AdminUI.SecondaryButton
              onClick={() => {
                if (window.confirm(`Make season ${currSeason.seasonNumber} the current season? The Ranking, Insights and Predictions pages will switch to it.`)) setCurrent.mutate(currSeason);
              }}
              disabled={setCurrent.isPending}
            >
              {setCurrent.isPending ? 'Saving...' : 'Make current'}
            </AdminUI.SecondaryButton>
          )}
          {setCurrent.isError && <AdminUI.ErrorMsg />}
          {isDaily && (
            <label className="flex items-center gap-2 text-xs text-[#888]">
              Premiere
              <AdminUI.Input
                type="date"
                value={isoToDateInput(currSeason.premiereDate)}
                onChange={e => updatePremiereDate.mutate({ seasonId: currSeason.id, premiereDate: e.target.value ? dateInputToIso(e.target.value) : null })}
                style={{ width: 'auto' }}
              />
            </label>
          )}
          <AdminUI.DangerButton onClick={() => { if (window.confirm(`Delete season ${currSeason.seasonNumber}?`)) remove.mutate(currSeason.id) }} />
        </div>
      )}
      {currSeason && (
        <div className="admin-picker-row admin-season-end-row">
          <label className="flex items-center gap-2 text-xs text-[#888]">
            Pre-season opens
            <AdminUI.Input
              type="datetime-local"
              aria-label="Pre-season ranking opens at"
              value={startInput}
              onChange={e => setStartInput(e.target.value)}
              style={{ width: 'auto' }}
            />
          </label>
          <AdminUI.SecondaryButton
            onClick={() => startInput && updateStartDate.mutate({ seasonId: currSeason.id, startDate: new Date(startInput).toISOString() })}
            disabled={!startInput || updateStartDate.isPending || startInput === isoToDateTimeLocal(currSeason.startDate)}
          >
            {updateStartDate.isPending ? 'Saving...' : 'Save start'}
          </AdminUI.SecondaryButton>
          {currSeason.startDate && (
            <AdminUI.SecondaryButton
              onClick={() => updateStartDate.mutate({ seasonId: currSeason.id, startDate: null })}
              disabled={updateStartDate.isPending}
            >
              Clear start
            </AdminUI.SecondaryButton>
          )}
          <span className="text-xs text-[#888]">
            {!currSeason.startDate
              ? 'No pre-season ranking'
              : new Date(currSeason.startDate).getTime() > Date.now()
                ? `Pre-season ranking opens ${formatEndDate(currSeason.startDate)}`
                : isPreSeasonOpen(currSeason)
                  ? (getFirstAirMs(currSeason) === Infinity
                    ? 'Pre-season ranking open until the first episode airs'
                    : `Pre-season ranking open — locks ${formatEndDate(new Date(getFirstAirMs(currSeason)).toISOString())}`)
                  : 'Pre-season ranking locked — the first episode has aired'}
          </span>
          {updateStartDate.isError && <AdminUI.ErrorMsg />}
        </div>
      )}
      {currSeason && (
        <div className="admin-picker-row admin-season-end-row">
          <label className="flex items-center gap-2 text-xs text-[#888]">
            Ends
            <AdminUI.Input
              type="datetime-local"
              aria-label="Season end date and time"
              value={endInput}
              onChange={e => setEndInput(e.target.value)}
              style={{ width: 'auto' }}
            />
          </label>
          <AdminUI.SecondaryButton
            onClick={() => endInput && updateEndDate.mutate({ seasonId: currSeason.id, endDate: new Date(endInput).toISOString() })}
            disabled={!endInput || updateEndDate.isPending || endInput === isoToDateTimeLocal(currSeason.endDate)}
          >
            {updateEndDate.isPending ? 'Saving...' : 'Save end'}
          </AdminUI.SecondaryButton>
          {currSeason.endDate && (
            <AdminUI.SecondaryButton
              onClick={() => updateEndDate.mutate({ seasonId: currSeason.id, endDate: null })}
              disabled={updateEndDate.isPending}
            >
              Clear end
            </AdminUI.SecondaryButton>
          )}
          <span className="text-xs text-[#888]">
            {currSeason.endDate
              ? (isSeasonEnded(currSeason)
                ? `Ended ${formatEndDate(currSeason.endDate)} — rankings closed`
                : `Rankings close ${formatEndDate(currSeason.endDate)}`)
              : (isDaily ? 'No end set — a new day opens every day' : 'No end set')}
          </span>
          {updateEndDate.isError && <AdminUI.ErrorMsg />}
        </div>
      )}
      {adding && (
        <AdminUI.Modal title="Add new season" onClose={closeAdd}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <AdminUI.FormGroup label="Season number"><AdminUI.Input type="number" placeholder="47" min={1} value={form.seasonNumber || ''} onChange={e => setForm(f => ({ ...f, seasonNumber: parseInt(e.target.value) }))} /></AdminUI.FormGroup>
            {isDaily && (
              <AdminUI.FormGroup label="Premiere date"><AdminUI.Input type="date" value={form.premiereDateInput || ''} onChange={e => setForm(f => ({ ...f, premiereDateInput: e.target.value }))} /></AdminUI.FormGroup>
            )}
            <label className="flex items-center gap-2 text-xs text-[#888]">
              <AdminUI.Toggle checked={newSeasonIsCurrent} onChange={setMakeCurrent} title="Make this the current season" />
              Make this the current season
            </label>
            <AdminUI.PrimaryButton onClick={() => form.seasonNumber && create.mutate({ ...form, showId, makeCurrent: newSeasonIsCurrent, premiereDate: form.premiereDateInput ? dateInputToIso(form.premiereDateInput) : undefined })} disabled={create.isPending}>{create.isPending ? 'Adding...' : 'Add season'}</AdminUI.PrimaryButton>
            {create.isError && <AdminUI.ErrorMsg />}
          </div>
        </AdminUI.Modal>
      )}
    </div>
  )
}

export default AdminSeasons;
