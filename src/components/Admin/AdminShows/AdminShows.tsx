import { useMutation, useQueryClient } from "@tanstack/react-query";
import { addShow, deleteShow, getPredictionName, updateShowDisplayFullName, updateShowEpisodeLength, updateShowFormat, updateShowRankingMode } from "../../../utils/util";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { RankingModes, ShowFormats, type RankingMode, type Show, type ShowFormat } from "../../../utils/Constants";
import * as AdminUI from "../../../utils/AdminComponents";
import { showsQueryKey, useShows } from "../../../hooks/queries";
import { slugifyShowName } from "../../../utils/slug";
import AdminShowLogo from "../AdminShowLogo/AdminShowLogo";
import { DEFAULT_EPISODE_LENGTH_MINUTES, getCurrentSeason } from "../../../utils/episodeRankability";

// The show's default episode length, used by every episode without its own
// (set per episode in the episode list's Edit). Keyed by show id where it's
// rendered, so an unsaved value doesn't carry over to another show.
const EpisodeLengthSetting = ({ show }: { show: Show }) => {
    const qc = useQueryClient();
    const saved = show.episodeLengthMinutes ?? DEFAULT_EPISODE_LENGTH_MINUTES;
    const [input, setInput] = useState(String(saved));
    const minutes = Number(input);
    const valid = Number.isInteger(minutes) && minutes >= 1 && minutes <= 600;
    const save = useMutation({
        mutationFn: () => updateShowEpisodeLength(show.id, minutes),
        onSuccess: () => {
            qc.setQueryData<Show[]>(showsQueryKey(), old => old?.map(s => s.id === show.id ? { ...s, episodeLengthMinutes: minutes } : s));
            qc.invalidateQueries({ queryKey: showsQueryKey() });
        },
    });
    return (
        <AdminUI.SettingRow
            label="Episode length"
            hint={valid
                ? "Ranking opens, and the next episode's prediction opens, this long after each episode starts. Episodes with their own length keep it."
                : "Enter a whole number of minutes from 1 to 600."}
        >
            <span className="w-[5rem]">
                <AdminUI.Input
                    type="number"
                    min={1}
                    max={600}
                    aria-label="Default episode length in minutes"
                    value={input}
                    onChange={e => { save.reset(); setInput(e.target.value); }}
                />
            </span>
            <span className="text-xs text-[#888]">minutes</span>
            <AdminUI.SecondaryButton
                aria-label="Save episode length"
                onClick={() => save.mutate()}
                disabled={!valid || minutes === saved || save.isPending}
            >
                {save.isPending ? 'Saving...' : 'Save'}
            </AdminUI.SecondaryButton>
            {save.isError && <AdminUI.ErrorMsg />}
        </AdminUI.SettingRow>
    );
};

interface AdminShowsProps {
    showId?: string;
}

type NewShowForm = Partial<Show> & { firstSeasonNumber?: number };
const EMPTY_FORM: NewShowForm = { firstSeasonNumber: 1, rankingMode: RankingModes.EPISODE };

const RANKING_MODE_OPTIONS = [
    { value: RankingModes.EPISODE, label: 'By episode' },
    { value: RankingModes.DAILY, label: 'Daily' },
];
const NAME_OPTIONS = [
    { value: 'first', label: 'First name' },
    { value: 'full', label: 'Full name' },
] as const;
const FORMAT_OPTIONS = [
    { value: ShowFormats.STANDARD, label: 'Standard' },
    { value: ShowFormats.TRAITORS, label: 'The Traitors' },
];
// Used for the "Prediction names" example when the current season has no
// contestant whose full name differs from their first name.
const EXAMPLE_CONTESTANT = { name: 'Moh Dafok' };

const AdminShows = ({ showId }: AdminShowsProps) => {
    const navigate = useNavigate();
    const qc = useQueryClient()
    const [form, setForm] = useState<NewShowForm>(EMPTY_FORM)
    const [adding, setAdding] = useState(false)
    const { data: shows = [] } = useShows()
    const currShow = shows.find(s => s.id === showId);
    // A ranking-mode choice that hasn't been confirmed yet. Keyed by show and
    // discarded (during render, not in an effect, so the other show's choice
    // never flashes) as soon as a different show is selected.
    const [pendingMode, setPendingMode] = useState<{ showId: string; rankingMode: RankingMode } | null>(null);
    if (pendingMode && pendingMode.showId !== showId) setPendingMode(null);
    const selectedMode = pendingMode && pendingMode.showId === currShow?.id ? pendingMode.rankingMode : currShow?.rankingMode;
    const modeChanged = !!currShow && selectedMode !== currShow.rankingMode;

    const selectShow = (id: string) => {
        const show = shows.find(s => s.id === id);
        navigate(show ? `/admin/${slugifyShowName(show.name)}` : '/admin');
    };

    const closeAdd = () => { setAdding(false); setForm(EMPTY_FORM); };

    // addShow also creates the show's first season, so navigating to the new
    // show's slug lands straight on an editable season.
    const create = useMutation({
        mutationFn: addShow,
        onSuccess: (_data, variables) => {
            qc.invalidateQueries({ queryKey: showsQueryKey() });
            closeAdd();
            if (variables.name) navigate(`/admin/${slugifyShowName(variables.name)}`);
        }
    })
    const remove = useMutation({
        mutationFn: async (showId: string) => {
            await deleteShow(showId);
            return showId;
        },
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: showsQueryKey() });
            navigate('/admin');
        }
    })
    const updateMode = useMutation({
        mutationFn: ({ showId, rankingMode }: { showId: string; rankingMode: RankingMode }) => updateShowRankingMode(showId, rankingMode),
        onSuccess: (_data, { showId, rankingMode }) => {
            // Write the new mode into the cached tree right away: the full
            // GET /api/shows refetch below is slow (it also creates DAILY
            // episode rows first), so waiting on it alone left the old mode
            // showing for seconds after the save had already succeeded.
            qc.setQueryData<Show[]>(showsQueryKey(), old => old?.map(s => s.id === showId ? { ...s, rankingMode } : s));
            setPendingMode(null);
            qc.invalidateQueries({ queryKey: showsQueryKey() });
        }
    })

    // Predictions page shows full names (e.g. drag names) instead of first
    // names. Instant toggle: it only changes how names are displayed.
    const updateFullName = useMutation({
        mutationFn: ({ showId, displayFullName }: { showId: string; displayFullName: boolean }) => updateShowDisplayFullName(showId, displayFullName),
        onSuccess: (_data, { showId, displayFullName }) => {
            qc.setQueryData<Show[]>(showsQueryKey(), old => old?.map(s => s.id === showId ? { ...s, displayFullName } : s));
            qc.invalidateQueries({ queryKey: showsQueryKey() });
        }
    })

    // The Traitors format adds Murdered/Banished eliminations and
    // Faithful/Traitor teams; it doesn't change any data, so it saves instantly.
    const updateFormat = useMutation({
        mutationFn: ({ showId, format }: { showId: string; format: ShowFormat }) => updateShowFormat(showId, format),
        onSuccess: (_data, { showId, format }) => {
            qc.setQueryData<Show[]>(showsQueryKey(), old => old?.map(s => s.id === showId ? { ...s, format } : s));
            qc.invalidateQueries({ queryKey: showsQueryKey() });
        }
    })

    // A real contestant (whose full name differs from their first name) to
    // show what the "Prediction names" choice does.
    const exampleContestant = [...(getCurrentSeason(currShow)?.contestants ?? [])]
        .sort((a, b) => a.name.localeCompare(b.name))
        .find(c => getPredictionName(c, { displayFullName: false }) !== c.name.trim()) ?? EXAMPLE_CONTESTANT;

    return (
        <div className="admin-panel">
            <div className="admin-picker-field">
                <span className="admin-picker-label">Show</span>
                <AdminUI.Select aria-label="Show" value={showId ?? ''} onChange={e => selectShow(e.target.value)}>
                    <option value="">Select a show...</option>
                    {[...shows].sort((a, b) => a.name.localeCompare(b.name)).map(show => <option key={show.id} value={show.id}>{show.name}</option>)}
                </AdminUI.Select>
                <AdminUI.SecondaryButton onClick={() => setAdding(true)}>+ New show</AdminUI.SecondaryButton>
            </div>
            {currShow && (
                <>
                    <div className="admin-settings">
                        <AdminUI.SettingRow label="Logo" hint={currShow.network ? `Network: ${currShow.network}` : undefined}>
                            <AdminShowLogo key={currShow.id} show={currShow} />
                        </AdminUI.SettingRow>
                        {/* An explicit Confirm rather than saving on click:
                            switching to Daily makes the server auto-create a
                            "Day N" episode per day (not undone by switching
                            back), so a stray click shouldn't trigger it. */}
                        <AdminUI.SettingRow
                            label="Ranking mode"
                            hint={modeChanged && selectedMode === RankingModes.DAILY && !updateMode.isError
                                ? 'Creates an episode for each day since the season premiere'
                                : undefined}
                        >
                            <AdminUI.Segmented
                                label="Ranking mode"
                                name={`ranking-mode-${currShow.id}`}
                                options={RANKING_MODE_OPTIONS}
                                value={selectedMode ?? RankingModes.EPISODE}
                                disabled={updateMode.isPending}
                                onChange={mode => { updateMode.reset(); setPendingMode({ showId: currShow.id, rankingMode: mode }); }}
                            />
                            {modeChanged && selectedMode && (
                                <>
                                    <AdminUI.PrimaryButton
                                        onClick={() => updateMode.mutate({ showId: currShow.id, rankingMode: selectedMode })}
                                        disabled={updateMode.isPending}
                                        size="sm"
                                    >
                                        {updateMode.isPending ? (
                                            <span className="inline-flex items-center gap-1.5">
                                                <span aria-hidden="true" className="inline-block h-2.5 w-2.5 animate-spin rounded-full border-2 border-white border-t-transparent" />
                                                Saving...
                                            </span>
                                        ) : 'Confirm'}
                                    </AdminUI.PrimaryButton>
                                    <AdminUI.SecondaryButton onClick={() => { updateMode.reset(); setPendingMode(null); }} disabled={updateMode.isPending}>Cancel</AdminUI.SecondaryButton>
                                </>
                            )}
                            {updateMode.isError && <AdminUI.ErrorMsg />}
                        </AdminUI.SettingRow>
                        {/* Daily shows rank by calendar day, so length doesn't apply. */}
                        {currShow.rankingMode !== RankingModes.DAILY && <EpisodeLengthSetting key={currShow.id} show={currShow} />}
                        <AdminUI.SettingRow
                            label="Prediction names"
                            hint={<>Predictions shows “{getPredictionName(exampleContestant, currShow)}” rather than “{getPredictionName(exampleContestant, { displayFullName: !currShow.displayFullName })}”. Contestant icons always use first names.</>}
                        >
                            <AdminUI.Segmented
                                label="Prediction names"
                                name={`prediction-names-${currShow.id}`}
                                options={[...NAME_OPTIONS]}
                                value={currShow.displayFullName ? 'full' : 'first'}
                                disabled={updateFullName.isPending}
                                onChange={choice => updateFullName.mutate({ showId: currShow.id, displayFullName: choice === 'full' })}
                            />
                            {updateFullName.isError && <AdminUI.ErrorMsg />}
                        </AdminUI.SettingRow>
                        <AdminUI.SettingRow
                            label="Format"
                            hint={currShow.format === ShowFormats.TRAITORS ? 'Adds Murdered/Banished eliminations and Faithful/Traitor teams' : undefined}
                        >
                            <AdminUI.Segmented
                                label="Format"
                                name={`format-${currShow.id}`}
                                options={FORMAT_OPTIONS}
                                value={currShow.format ?? ShowFormats.STANDARD}
                                disabled={updateFormat.isPending}
                                onChange={format => updateFormat.mutate({ showId: currShow.id, format })}
                            />
                            {updateFormat.isError && <AdminUI.ErrorMsg />}
                        </AdminUI.SettingRow>
                    </div>
                    <div className="admin-panel-danger">
                        <AdminUI.DangerButton
                            onClick={() => { if (window.confirm(`Delete ${currShow.name}, with all its seasons, contestants, episodes and rankings?`)) remove.mutate(currShow.id) }}
                            disabled={remove.isPending}
                        >
                            Delete show
                        </AdminUI.DangerButton>
                    </div>
                </>
            )}
            {adding && (
                <AdminUI.Modal title="Add new show" onClose={closeAdd}>
                    <div className="flex flex-col gap-3">
                        <AdminUI.FormGroup label="Show name"><AdminUI.Input placeholder="e.g. Survivor" value={form.name || ''} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} /></AdminUI.FormGroup>
                        <AdminUI.FormGroup label="Network"><AdminUI.Input placeholder="e.g. CBS" value={form.network || ''} onChange={e => setForm(f => ({ ...f, network: e.target.value }))} /></AdminUI.FormGroup>
                        <AdminUI.FormGroup label="First season #"><AdminUI.Input type="number" placeholder="47" min={1} value={form.firstSeasonNumber || ''} onChange={e => setForm(f => ({ ...f, firstSeasonNumber: parseInt(e.target.value) || 1 }))} /></AdminUI.FormGroup>
                        <AdminUI.FormGroup label="Ranking mode">
                            <div>
                                <AdminUI.Segmented
                                    label="New show ranking mode"
                                    name="new-show-ranking-mode"
                                    options={RANKING_MODE_OPTIONS}
                                    value={form.rankingMode ?? RankingModes.EPISODE}
                                    onChange={mode => setForm(f => ({ ...f, rankingMode: mode }))}
                                />
                            </div>
                        </AdminUI.FormGroup>
                        <AdminUI.PrimaryButton onClick={() => form.name?.trim() && create.mutate(form)} disabled={create.isPending}>{create.isPending ? 'Adding...' : 'Add show'}</AdminUI.PrimaryButton>
                        {create.isError && <AdminUI.ErrorMsg />}
                    </div>
                </AdminUI.Modal>
            )}
        </div>
    )
};

export default AdminShows;
