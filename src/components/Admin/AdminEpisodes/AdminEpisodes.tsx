import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { addEpisode, deleteEpisode, setEpisodeEliminationCount, setEpisodeFinale, setEpisodeMurderBanishCounts } from "../../../utils/util";
import { RankingModes, ShowFormats, type Episode } from "../../../utils/Constants";
import * as AdminUI from "../../../utils/AdminComponents";
import { showsQueryKey, useSeasons, useShows } from "../../../hooks/queries";
import { isSeasonEnded } from "../../../utils/episodeRankability";

interface AdminEpisodesProps {
    showId: string;
    seasonId: string;
}

const AdminEpisodes = ({ showId, seasonId }: AdminEpisodesProps) => {
    const { data: shows = [] } = useShows();
    const currShow = shows.find(s => s.id === showId);
    const qc = useQueryClient()
    const [airDate, setAirDate] = useState("");
    const [airTime, setAirTime] = useState("20:00");
    const { data: seasons = [], isLoading } = useSeasons(showId)
    const currSeason = seasons.find(s => s.id === seasonId);
    // The pre-season row is managed by the season's start date, not here.
    const episodes = [...(currSeason?.episodes ?? [])].filter(e => !e.isPreSeason).sort((a, b) => a.episodeNumber - b.episodeNumber);
    const create = useMutation({ mutationFn: (newEpisode: Partial<Episode>) => addEpisode(newEpisode), onSuccess: () => { qc.invalidateQueries({ queryKey: showsQueryKey() }); setAirDate(""); setAirTime("20:00"); } })
    const remove = useMutation({ mutationFn: (episodeId: string) => deleteEpisode(episodeId), onSuccess: () => qc.invalidateQueries({ queryKey: showsQueryKey() }) })
    // Marking an episode as the finale clears it from any other episode in the season (server-side).
    const markFinale = useMutation({
        mutationFn: ({ episodeId, isFinale }: { episodeId: string; isFinale: boolean }) => setEpisodeFinale(episodeId, isFinale),
        onSuccess: () => qc.invalidateQueries({ queryKey: showsQueryKey() }),
    })

    // How many contestants leave each episode; predictions must pick that many.
    const setCount = useMutation({
        mutationFn: ({ episodeId, eliminationCount }: { episodeId: string; eliminationCount: number }) => setEpisodeEliminationCount(episodeId, eliminationCount),
        onSuccess: () => qc.invalidateQueries({ queryKey: showsQueryKey() }),
    })

    // The Traitors: murders and banishments are set separately (their sum is
    // the episode's eliminationCount).
    const isTraitors = currShow?.format === ShowFormats.TRAITORS;
    const setSplit = useMutation({
        mutationFn: ({ episodeId, murderCount, banishCount }: { episodeId: string; murderCount: number; banishCount: number }) =>
            setEpisodeMurderBanishCounts(episodeId, murderCount, banishCount),
        onSuccess: () => qc.invalidateQueries({ queryKey: showsQueryKey() }),
    })
    const countSelect = (label: string, title: string, ariaLabel: string, value: number, disabled: boolean, onChange: (n: number) => void) => (
        <label className="text-xs text-[#888] flex items-center gap-1" title={title}>
            {label}
            <select
                aria-label={ariaLabel}
                value={value}
                disabled={disabled}
                onChange={e => onChange(Number(e.target.value))}
                className="border rounded px-1 py-0.5 text-xs"
            >
                {[0, 1, 2, 3, 4].map(n => <option key={n} value={n}>{n}</option>)}
            </select>
        </label>
    )

    const formatDate = (d?: string) => d ? new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : 'TBD'

    // Mirrors the server's POST /episodes/create guard: no episodes once the
    // season has ended, or airing after its end date.
    const seasonEnded = isSeasonEnded(currSeason);
    const airsAfterEnd = !!airDate && !!currSeason?.endDate
        && new Date(`${airDate}T${airTime}:00`).getTime() > new Date(currSeason.endDate).getTime();
    const endBlockReason = seasonEnded
        ? 'This season has ended — no new episodes can be added.'
        : airsAfterEnd ? "That air time is after the season's end date." : null;

    const handleCreate = () => {
        if (!airDate || endBlockReason) return;
        const isoAirDate = new Date(`${airDate}T${airTime}:00`).toISOString();
        create.mutate({ seasonId, airDate: isoAirDate });
    }

    return (
        <AdminUI.TwoCol>
            {currShow?.rankingMode === RankingModes.DAILY ? (
                <AdminUI.Card title="Add episode">
                    <p className="text-sm text-[#888]">Episodes are created automatically each day for daily-ranking shows. Set the season's premiere date and end date in the season bar above to control when they start and stop.</p>
                </AdminUI.Card>
            ) : (
            <AdminUI.Card title="Add episode">
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <AdminUI.FormGroup label="Air date"><AdminUI.Input type="date" value={airDate} onChange={e => setAirDate(e.target.value)} /></AdminUI.FormGroup>
                <AdminUI.FormGroup label="Air time"><AdminUI.Input type="time" value={airTime} onChange={e => setAirTime(e.target.value)} /></AdminUI.FormGroup>
                <AdminUI.PrimaryButton onClick={handleCreate} disabled={create.isPending || !airDate || !!endBlockReason}>{create.isPending ? 'Adding...' : 'Add episode'}</AdminUI.PrimaryButton>
                {endBlockReason && <p className="text-xs text-[#A32D2D]">{endBlockReason}</p>}
                {create.isError && <AdminUI.ErrorMsg />}
            </div>
            </AdminUI.Card>
            )}
            <AdminUI.Card title="All episodes">
            <div className="admin-scroll-list">
            {isLoading && <AdminUI.EmptyState message="Loading..." />}
            {!isLoading && episodes.length === 0 && <AdminUI.EmptyState message="No episodes yet. Add one!" />}
            {episodes.map(ep => (
                <AdminUI.ListItem key={ep.id}
                    left={<><AdminUI.Avatar name={`E${ep.episodeNumber}`} rounded /><AdminUI.ItemInfo name={`Episode ${ep.episodeNumber}`} meta={`Season ${currSeason?.seasonNumber ?? '?'} · ${formatDate(ep.airDate)}`} /></>}
                    right={<>
                        {ep.isFinale && <AdminUI.Badge label="Finale" variant="purple" />}
                        {!ep.isFinale && isTraitors && (() => {
                            const murders = ep.murderCount ?? 0;
                            const banished = Math.max(0, (ep.eliminationCount ?? 1) - murders);
                            return <>
                                {countSelect("Murders", "How many murders this episode reveals", `Murders in episode ${ep.episodeNumber}`, murders, setSplit.isPending,
                                    n => setSplit.mutate({ episodeId: ep.id, murderCount: n, banishCount: banished }))}
                                {countSelect("Banished", "How many players are banished this episode", `Banishments in episode ${ep.episodeNumber}`, banished, setSplit.isPending,
                                    n => setSplit.mutate({ episodeId: ep.id, murderCount: murders, banishCount: n }))}
                            </>;
                        })()}
                        {!ep.isFinale && !isTraitors && countSelect("Elims", "How many contestants leave this episode (0 = no elimination)", `Eliminations in episode ${ep.episodeNumber}`,
                            ep.eliminationCount ?? 1, setCount.isPending, n => setCount.mutate({ episodeId: ep.id, eliminationCount: n }))}
                        <AdminUI.SecondaryButton
                            onClick={() => markFinale.mutate({ episodeId: ep.id, isFinale: !ep.isFinale })}
                            disabled={markFinale.isPending}
                        >
                            {ep.isFinale ? 'Unmark finale' : 'Mark finale'}
                        </AdminUI.SecondaryButton>
                        <AdminUI.DangerButton onClick={() => remove.mutate(ep.id)} />
                    </>}
                />
            ))}
            </div>
            {(markFinale.isError || setCount.isError) && <AdminUI.ErrorMsg />}
            </AdminUI.Card>
        </AdminUI.TwoCol>
    )
};

export default AdminEpisodes;
