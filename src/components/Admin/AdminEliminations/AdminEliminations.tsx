import { useMutation, useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
import { EliminationTypes, ShowFormats, type EliminationEntry, type EliminationType } from "../../../utils/Constants"
import { addElimination, deleteElimination, formatPlacement } from "../../../utils/util"
import * as AdminUI from "../../../utils/AdminComponents"
import { eliminationsBySeasonQueryKey, showsQueryKey, useEliminationsBySeason, useSeasons, useShows } from "../../../hooks/queries"

interface AdminEliminationsProps {
    showId: string;
    seasonId: string;
}

// The Traitors: players leave by being murdered or banished, and a winning
// team's members all win (placement 1), so there's no runner-up. ELIMINATED
// is kept for a losing finalist.
const TRAITORS_TYPES: EliminationType[] = ['MURDERED', 'BANISHED', 'QUIT', 'MEDICAL', 'WINNER', 'ELIMINATED']
const STANDARD_TYPES: EliminationType[] = ['ELIMINATED', 'QUIT', 'MEDICAL', 'WINNER', 'RUNNER_UP']

const AdminEliminations = ({ showId, seasonId }: AdminEliminationsProps) => {
    const qc = useQueryClient()
    const { data: shows = [] } = useShows();
    const isTraitors = shows.find(s => s.id === showId)?.format === ShowFormats.TRAITORS;
    const defaultType: EliminationType = isTraitors ? EliminationTypes.BANISHED : EliminationTypes.ELIMINATED
    const [elimination, setElimination] = useState<Partial<EliminationEntry>>({ eliminationType: defaultType })
    const { data: seasons = [] } = useSeasons(showId);
    const currSeason = seasons.find(s => s.id === seasonId);
    const episodes = [...(currSeason?.episodes ?? [])].filter(e => !e.isPreSeason).sort((a, b) => a.episodeNumber - b.episodeNumber);
    const contestants = [...(currSeason?.contestants ?? [])].sort((a, b) => a.name.localeCompare(b.name));
    const { data: eliminations = [], isLoading } = useEliminationsBySeason(seasonId)
    const create = useMutation({
        mutationFn: () => addElimination(elimination),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: eliminationsBySeasonQueryKey(seasonId) });
            qc.invalidateQueries({ queryKey: showsQueryKey() });
            setElimination({ eliminationType: defaultType });
        }
    })
    const remove = useMutation({
        mutationFn: deleteElimination,
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: eliminationsBySeasonQueryKey(seasonId) });
            qc.invalidateQueries({ queryKey: showsQueryKey() });
        }
    })

    const ELIM_LABELS: Record<EliminationType, string> = {
        ELIMINATED: isTraitors ? 'Lost in final' : 'Eliminated', QUIT: 'Quit', MEDICAL: 'Medical removal', WINNER: 'Winner', RUNNER_UP: 'Runner-up',
        MURDERED: 'Murdered', BANISHED: 'Banished',
    }
    const ELIM_VARIANTS: Record<EliminationType, AdminUI.BadgeVariant> = {
        ELIMINATED: 'red', QUIT: 'amber', MEDICAL: 'amber', WINNER: 'green', RUNNER_UP: 'purple',
        MURDERED: 'red', BANISHED: 'red',
    }
    const typeOptions = isTraitors ? TRAITORS_TYPES : STANDARD_TYPES
    // Winner and runner-up always mean 1st and 2nd (the server sets these too).
    const FIXED_PLACEMENTS: Partial<Record<EliminationType, number>> = { WINNER: 1, RUNNER_UP: 2 }
    const fixedPlacement = elimination.eliminationType ? FIXED_PLACEMENTS[elimination.eliminationType] : undefined

    return (
        <AdminUI.TwoCol>
            <AdminUI.Card title="Log elimination">
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <AdminUI.FormGroup label="Episode">
                <AdminUI.Select value={elimination.episodeId || ''} onChange={e => setElimination(f => ({ ...f, episodeId: e.target.value }))}>
                    <option value="">Select an episode...</option>
                    {episodes.map(episode => <option key={episode.id} value={episode.id}>Episode {episode.episodeNumber}</option>)}
                </AdminUI.Select>
                </AdminUI.FormGroup>
                <AdminUI.FormGroup label="Contestant eliminated">
                <AdminUI.Select value={elimination.contestantId || ''} onChange={e => setElimination(f => ({ ...f, contestantId: e.target.value }))}>
                    <option value="">Select a contestant...</option>
                    {contestants.filter(c => c.status === 'ACTIVE').map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                </AdminUI.Select>
                </AdminUI.FormGroup>
                <AdminUI.FormGroup label="Elimination type">
                <AdminUI.Select aria-label="Elimination type" value={elimination.eliminationType} onChange={e => setElimination(f => ({ ...f, eliminationType: e.target.value as EliminationType }))}>
                    {typeOptions.map(v => <option key={v} value={v}>{ELIM_LABELS[v]}</option>)}
                </AdminUI.Select>
                </AdminUI.FormGroup>
                <AdminUI.FormGroup label="Final placement (finalists only)">
                <AdminUI.Input
                    type="number"
                    min={1}
                    step={1}
                    placeholder="Leave blank for an ordinary elimination"
                    aria-label="Final placement"
                    disabled={fixedPlacement !== undefined}
                    value={fixedPlacement ?? elimination.placement ?? ''}
                    onChange={e => {
                        const value = parseInt(e.target.value, 10)
                        setElimination(f => ({ ...f, placement: Number.isInteger(value) && value >= 1 ? value : null }))
                    }}
                />
                </AdminUI.FormGroup>
                <AdminUI.PrimaryButton onClick={() => elimination.episodeId && elimination.contestantId && create.mutate()} disabled={create.isPending}>{create.isPending ? 'Logging...' : 'Log elimination'}</AdminUI.PrimaryButton>
                {create.isError && <AdminUI.ErrorMsg />}
            </div>
            </AdminUI.Card>
            <AdminUI.Card title="Elimination history">
            {isLoading && <AdminUI.EmptyState message="Loading..." />}
            {!isLoading && eliminations.length === 0 && <AdminUI.EmptyState message="No eliminations logged yet." />}
            <div className="admin-scroll-list">
            {eliminations.map(elim => {
                    const contestant = contestants.find(c => c.id === elim.contestantId)
                    const episode = episodes.find(e => e.id === elim.episodeId)
                    return (
                    <div key={elim.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '0.6rem 0', borderBottom: '0.5px solid var(--color-border-tertiary,#e5e5e5)' }}>
                        <span style={{ fontSize: 12, color: 'var(--color-text-secondary,#888)', minWidth: 40 }}>E{episode?.episodeNumber || '?'}</span>
                        <AdminUI.Avatar name={contestant?.name || '?'} size={28} />
                        <span style={{ fontSize: 14, flex: 1 }}>{contestant?.name || 'Unknown'}</span>
                        {elim.placement != null && FIXED_PLACEMENTS[elim.eliminationType] === undefined && (
                            <AdminUI.Badge label={`${formatPlacement(elim.placement)} place`} variant="gray" />
                        )}
                        <AdminUI.Badge label={ELIM_LABELS[elim.eliminationType]} variant={ELIM_VARIANTS[elim.eliminationType]} />
                        <AdminUI.DangerButton onClick={() => remove.mutate(elim.id)} />
                    </div>
                    )
            })}
            </div>
            </AdminUI.Card>
        </AdminUI.TwoCol>
    )
}

export default AdminEliminations;
