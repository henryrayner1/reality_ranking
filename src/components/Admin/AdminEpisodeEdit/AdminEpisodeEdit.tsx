import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { Episode, Show } from "../../../utils/Constants";
import * as AdminUI from "../../../utils/AdminComponents";
import { showsQueryKey } from "../../../hooks/queries";
import { isoToDateTimeLocal, updateEpisode } from "../../../utils/util";
import { DEFAULT_EPISODE_LENGTH_MINUTES } from "../../../utils/episodeRankability";

interface AdminEpisodeEditProps {
    episode: Episode;
    show: Show;
    onClose: () => void;
}

const LENGTH_OPTIONS = [
    { value: "default", label: "Show default" },
    { value: "custom", label: "Custom" },
] as const;

// Edits one episode's air time and length. The length is either the show's
// default (Show.episodeLengthMinutes, set in the show panel) or the
// episode's own, for outliers like a two-hour finale. Ranking opens, and the
// next episode's prediction opens, once the episode has finished (air time +
// length). Only changed fields are sent; the server refuses an air time out
// of order with the neighbouring episodes, and shows why.
const AdminEpisodeEdit = ({ episode, show, onClose }: AdminEpisodeEditProps) => {
    const qc = useQueryClient();
    const showDefault = show.episodeLengthMinutes ?? DEFAULT_EPISODE_LENGTH_MINUTES;
    const [airInput, setAirInput] = useState(isoToDateTimeLocal(episode.airDate));
    const [lengthMode, setLengthMode] = useState<"default" | "custom">(episode.lengthMinutes != null ? "custom" : "default");
    const [lengthInput, setLengthInput] = useState(String(episode.lengthMinutes ?? showDefault));

    const customLength = Number(lengthInput);
    const lengthValid = lengthMode === "default" || (Number.isInteger(customLength) && customLength >= 1 && customLength <= 600);
    const newLength = lengthMode === "default" ? null : customLength;
    const airChanged = !!airInput && airInput !== isoToDateTimeLocal(episode.airDate);
    const lengthChanged = newLength !== (episode.lengthMinutes ?? null);

    const save = useMutation({
        mutationFn: () => updateEpisode(episode.id, {
            ...(airChanged ? { airDate: new Date(airInput).toISOString() } : {}),
            ...(lengthChanged ? { lengthMinutes: newLength } : {}),
        }),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: showsQueryKey() });
            onClose();
        },
    });

    return (
        <AdminUI.Modal title={`Edit episode ${episode.episodeNumber}`} onClose={onClose}>
            <div className="flex flex-col gap-3">
                <AdminUI.FormGroup label="Air date and time">
                    <AdminUI.Input
                        type="datetime-local"
                        aria-label="Air date and time"
                        value={airInput}
                        onChange={e => setAirInput(e.target.value)}
                    />
                </AdminUI.FormGroup>
                <AdminUI.FormGroup label="Length">
                    <div className="flex flex-wrap items-center gap-2">
                        <AdminUI.Segmented
                            label="Length"
                            name={`episode-length-${episode.id}`}
                            options={[...LENGTH_OPTIONS]}
                            value={lengthMode}
                            onChange={mode => setLengthMode(mode)}
                        />
                        {lengthMode === "custom" ? (
                            <label className="flex items-center gap-1.5 text-xs text-[#888]">
                                <span className="w-[5rem]">
                                    <AdminUI.Input
                                        type="number"
                                        min={1}
                                        max={600}
                                        aria-label="Length in minutes"
                                        value={lengthInput}
                                        onChange={e => setLengthInput(e.target.value)}
                                    />
                                </span>
                                minutes
                            </label>
                        ) : (
                            <span className="text-xs text-[#888]">{showDefault} minutes</span>
                        )}
                    </div>
                </AdminUI.FormGroup>
                <p className="text-xs text-[#888]">Ranking opens, and the next episode's prediction opens, once the episode has finished.</p>
                {!lengthValid && <p className="text-xs text-[#A32D2D]">Length must be a whole number of minutes from 1 to 600.</p>}
                {save.isError && <p className="text-xs text-[#A32D2D]" role="alert">{(save.error as Error).message}</p>}
                <div className="flex justify-end gap-2">
                    <AdminUI.SecondaryButton onClick={onClose} disabled={save.isPending}>Cancel</AdminUI.SecondaryButton>
                    <AdminUI.PrimaryButton
                        size="sm"
                        onClick={() => save.mutate()}
                        disabled={save.isPending || !lengthValid || (!airChanged && !lengthChanged)}
                    >
                        {save.isPending ? "Saving..." : "Save"}
                    </AdminUI.PrimaryButton>
                </div>
            </div>
        </AdminUI.Modal>
    );
};

export default AdminEpisodeEdit;
