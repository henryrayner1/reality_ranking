import { useMutation, useQueryClient } from "@tanstack/react-query";
import { addSeason, changeCurrentSeason, deleteSeason, setEpisodeEliminationCount, updateSeasonEndDate, updateSeasonPremiereDate, updateSeasonStartDate } from "../../../utils/util";
import { useNavigate } from "react-router-dom";
import { useEffect, useState } from "react";
import { RankingModes, ShowFormats, type Season } from "../../../utils/Constants";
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

  // The Traitors: how many Traitors users pick pre-season, stored as the
  // pre-season row's eliminationCount (the row exists once a pre-season
  // start date has been saved).
  const preSeasonEpisode = currSeason?.episodes?.find(e => e.isPreSeason);
  const showTraitorPicks = currShow?.format === ShowFormats.TRAITORS && !isDaily && !!currSeason?.startDate && !!preSeasonEpisode;
  const setTraitorCount = useMutation({
    mutationFn: ({ episodeId, count }: { episodeId: string; count: number }) => setEpisodeEliminationCount(episodeId, count),
    onSuccess: () => qc.invalidateQueries({ queryKey: showsQueryKey() }),
  });

  const statusBadge = (season: Season) => isSeasonEnded(season)
    ? <AdminUI.Badge label="Ended" variant="red" />
    : <AdminUI.Badge label={isCurrent(season) ? 'Airing' : 'Not current'} variant={isCurrent(season) ? 'purple' : 'gray'} />;

  return (
    <div className="admin-panel">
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
        <>
          <div className="admin-settings">
            <AdminUI.SettingRow
              label="Status"
              hint={isCurrent(currSeason) ? 'The Ranking, Insights and Predictions pages show this season.' : undefined}
            >
              {statusBadge(currSeason)}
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
            </AdminUI.SettingRow>
            {isDaily && (
              <AdminUI.SettingRow label="Premiere" hint="A new day opens for ranking every day from this date.">
                <div className="w-[11rem]">
                  <AdminUI.Input
                    type="date"
                    aria-label="Premiere date"
                    value={isoToDateInput(currSeason.premiereDate)}
                    onChange={e => updatePremiereDate.mutate({ seasonId: currSeason.id, premiereDate: e.target.value ? dateInputToIso(e.target.value) : null })}
                  />
                </div>
              </AdminUI.SettingRow>
            )}
            <AdminUI.SettingRow
              label="Pre-season opens"
              hint={!currSeason.startDate
                ? 'No pre-season ranking'
                : new Date(currSeason.startDate).getTime() > Date.now()
                  ? `Pre-season ranking opens ${formatEndDate(currSeason.startDate)}`
                  : isPreSeasonOpen(currSeason)
                    ? (getFirstAirMs(currSeason) === Infinity
                      ? 'Pre-season ranking open until the first episode airs'
                      : `Pre-season ranking open — locks ${formatEndDate(new Date(getFirstAirMs(currSeason)).toISOString())}`)
                    : 'Pre-season ranking locked — the first episode has aired'}
            >
              <div className="w-[13.5rem]">
                <AdminUI.Input
                  type="datetime-local"
                  aria-label="Pre-season ranking opens at"
                  value={startInput}
                  onChange={e => setStartInput(e.target.value)}
                />
              </div>
              <AdminUI.SecondaryButton
                aria-label="Save pre-season start"
                onClick={() => startInput && updateStartDate.mutate({ seasonId: currSeason.id, startDate: new Date(startInput).toISOString() })}
                disabled={!startInput || updateStartDate.isPending || startInput === isoToDateTimeLocal(currSeason.startDate)}
              >
                {updateStartDate.isPending ? 'Saving...' : 'Save'}
              </AdminUI.SecondaryButton>
              {currSeason.startDate && (
                <AdminUI.SecondaryButton
                  aria-label="Clear pre-season start"
                  onClick={() => updateStartDate.mutate({ seasonId: currSeason.id, startDate: null })}
                  disabled={updateStartDate.isPending}
                >
                  Clear
                </AdminUI.SecondaryButton>
              )}
              {updateStartDate.isError && <AdminUI.ErrorMsg />}
            </AdminUI.SettingRow>
            {showTraitorPicks && preSeasonEpisode && (
              <AdminUI.SettingRow
                label="Traitors to pick"
                hint="Pre-season, users predict who the Traitors are by picking this many contestants."
              >
                <div className="w-[5rem]">
                  <AdminUI.Select
                    aria-label="Traitors to pick"
                    value={preSeasonEpisode.eliminationCount ?? 1}
                    disabled={setTraitorCount.isPending}
                    onChange={e => setTraitorCount.mutate({ episodeId: preSeasonEpisode.id, count: Number(e.target.value) })}
                  >
                    {[1, 2, 3, 4, 5, 6].map(n => <option key={n} value={n}>{n}</option>)}
                  </AdminUI.Select>
                </div>
                {setTraitorCount.isError && <AdminUI.ErrorMsg />}
              </AdminUI.SettingRow>
            )}
            <AdminUI.SettingRow
              label="Ends"
              hint={currSeason.endDate
                ? (isSeasonEnded(currSeason)
                  ? `Ended ${formatEndDate(currSeason.endDate)} — rankings closed`
                  : `Rankings close ${formatEndDate(currSeason.endDate)}`)
                : (isDaily ? 'No end set — a new day opens every day' : 'No end set')}
            >
              <div className="w-[13.5rem]">
                <AdminUI.Input
                  type="datetime-local"
                  aria-label="Season end date and time"
                  value={endInput}
                  onChange={e => setEndInput(e.target.value)}
                />
              </div>
              <AdminUI.SecondaryButton
                aria-label="Save end date"
                onClick={() => endInput && updateEndDate.mutate({ seasonId: currSeason.id, endDate: new Date(endInput).toISOString() })}
                disabled={!endInput || updateEndDate.isPending || endInput === isoToDateTimeLocal(currSeason.endDate)}
              >
                {updateEndDate.isPending ? 'Saving...' : 'Save'}
              </AdminUI.SecondaryButton>
              {currSeason.endDate && (
                <AdminUI.SecondaryButton
                  aria-label="Clear end date"
                  onClick={() => updateEndDate.mutate({ seasonId: currSeason.id, endDate: null })}
                  disabled={updateEndDate.isPending}
                >
                  Clear
                </AdminUI.SecondaryButton>
              )}
              {updateEndDate.isError && <AdminUI.ErrorMsg />}
            </AdminUI.SettingRow>
          </div>
          <div className="admin-panel-danger">
            <AdminUI.DangerButton
              onClick={() => { if (window.confirm(`Delete season ${currSeason.seasonNumber}, with its contestants, episodes and rankings?`)) remove.mutate(currSeason.id) }}
              disabled={remove.isPending}
            >
              Delete season
            </AdminUI.DangerButton>
          </div>
        </>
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
