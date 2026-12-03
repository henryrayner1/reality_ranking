import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { ShowFormats, Teams, type Contestant, type Team } from "../../../utils/Constants";
import {
  addContestant,
  deleteContestant,
  updateContestant,
  getIconLabel,
  uploadContestantPhoto,
} from "../../../utils/util";
import * as AdminUI from "../../../utils/AdminComponents";
import AvatarEditor from "react-avatar-editor";
import { showsQueryKey, useSeasons, useShows } from "../../../hooks/queries";

type ContestantChanges = Parameters<typeof updateContestant>[1];

// "Unknown" (team null) is for contestants added before the season reveals
// who the Traitors are; it's the default for a new contestant.
const UNKNOWN_TEAM = "UNKNOWN";
const TEAM_OPTIONS: { value: Team | typeof UNKNOWN_TEAM; label: string }[] = [
  { value: UNKNOWN_TEAM, label: "Unknown" },
  { value: Teams.FAITHFUL, label: "Faithful" },
  { value: Teams.TRAITOR, label: "Traitor" },
];

interface AdminContestantsProps {
  showId: string;
  seasonId: string;
}

const AdminContestants = ({ showId, seasonId }: AdminContestantsProps) => {
  const qc = useQueryClient();
  const [contestant, setContestant] = useState<Partial<Contestant>>({});
  const { data: shows = [] } = useShows();
  const currShow = shows.find(s => s.id === showId);
  const isTraitors = currShow?.format === ShowFormats.TRAITORS;
  const [image, setImage] = useState<File | null>(null);
  const [scale, setScale] = useState(1.2);
  const [isDragging, setIsDragging] = useState(false);
  const editorRef = useRef(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const formCardRef = useRef<HTMLDivElement>(null);

  // The same card doubles as "Add contestant" and "Edit contestant" — when
  // editingId is set, its dropzone/paste/drag-and-drop replace that
  // contestant's photo instead of supplying a new contestant's.
  const [editingId, setEditingId] = useState<string | null>(null);

  const handleFile = (f: File | null | undefined) => {
    if (f && f.type.startsWith("image/")) {
      setImage(f);
    }
  };

  // Global listener so a headshot can be pasted from anywhere on the page,
  // not just while the dropzone itself is focused.
  useEffect(() => {
    if (!currShow) return;
    const onWindowPaste = (e: ClipboardEvent) => {
      const item = Array.from(e.clipboardData?.items ?? []).find((i) =>
        i.type.startsWith("image/")
      );
      if (!item) return;
      e.preventDefault();
      handleFile(item.getAsFile());
    };
    window.addEventListener("paste", onWindowPaste);
    return () => window.removeEventListener("paste", onWindowPaste);
  }, [currShow]);

  const { data: seasons = [], isLoading } = useSeasons(showId);
  const currSeason = seasons.find((s) => s.id === seasonId);
  // Contestants live nested on each season (getSeasons already returns them)
  // rather than in a separate cache — this is the single source of truth
  // that Ranking/Insights also read via useShowTree, so a create/edit/delete
  // here is immediately visible there without a page reload.
  const contestants = useMemo(
    () => [...(currSeason?.contestants ?? [])].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" })),
    [currSeason]
  );
  const editingContestant = contestants.find((c) => c.id === editingId);
  // For the "Recruited in episode" choice (The Traitors only).
  const episodes = useMemo(
    () => [...(currSeason?.episodes ?? [])].filter((e) => !e.isPreSeason).sort((a, b) => a.episodeNumber - b.episodeNumber),
    [currSeason]
  );

  const resetForm = () => {
    setEditingId(null);
    setContestant({});
    setImage(null);
    setScale(1.2);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const create = useMutation({
    mutationFn: addContestant,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: showsQueryKey() });
      resetForm();
    },
  });
  const remove = useMutation({
    mutationFn: deleteContestant,
    onSuccess: (_data, removedId) => {
      qc.invalidateQueries({ queryKey: showsQueryKey() });
      // Removing the contestant currently being edited drops the card back
      // to Add mode.
      if (removedId === editingId) resetForm();
    },
  });
  const update = useMutation({
    mutationFn: ({ id, changes }: { id: string; changes: ContestantChanges }) =>
      updateContestant(id, changes),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: showsQueryKey() });
      resetForm();
    },
  });

  // Crops the current AvatarEditor image (if one was dropped/pasted/picked)
  // and uploads it, returning its photoUrl.
  const uploadCroppedImage = async (name: string): Promise<string | null> => {
    if (!image || !editorRef.current) return null;
    const canvas = editorRef.current.getImageScaledToCanvas().toDataURL();
    // Convert base64 to blob
    const res = await fetch(canvas);
    const blob = await res.blob();
    const fileName = `${name.replace(/\s+/g, "_").toLowerCase()}.png`;
    const file = new File([blob], fileName, { type: "image/png" });
    return uploadContestantPhoto(file, currShow?.name ?? "", currSeason?.seasonNumber ?? 0);
  };

  const handleSubmit = async () => {
    const name = contestant.name?.trim();
    if (!name) return;

    if (editingContestant) {
      const photoUrl = await uploadCroppedImage(name);
      const changes: ContestantChanges = {};
      if (name !== editingContestant.name) changes.name = name;
      const firstNameHasSpace = !!contestant.firstNameHasSpace;
      if (firstNameHasSpace !== !!editingContestant.firstNameHasSpace) changes.firstNameHasSpace = firstNameHasSpace;
      const nickname = contestant.nickname?.trim() || null;
      if (nickname !== (editingContestant.nickname?.trim() || null)) changes.nickname = nickname;
      if (isTraitors) {
        const team = contestant.team ?? null;
        if (team !== (editingContestant.team ?? null)) changes.team = team;
        const recruitedEpisodeId = team === Teams.TRAITOR ? contestant.recruitedEpisodeId || null : null;
        if (recruitedEpisodeId !== (editingContestant.recruitedEpisodeId ?? null)) changes.recruitedEpisodeId = recruitedEpisodeId;
      }
      if (photoUrl) changes.photoUrl = photoUrl;
      if (Object.keys(changes).length === 0) {
        resetForm();
        return;
      }
      update.mutate({ id: editingContestant.id, changes });
      return;
    }

    const photoUrl = await uploadCroppedImage(name);
    create.mutate({ ...contestant, seasonId, photoUrl });
  };

  const startEditing = (c: Contestant) => {
    setEditingId(c.id);
    setContestant({
      name: c.name,
      firstNameHasSpace: !!c.firstNameHasSpace,
      nickname: c.nickname ?? "",
      team: c.team ?? null,
      recruitedEpisodeId: c.recruitedEpisodeId ?? null,
    });
    setImage(null);
    setScale(1.2);
    if (fileInputRef.current) fileInputRef.current.value = "";
    formCardRef.current?.scrollIntoView?.({ behavior: "smooth", block: "nearest" });
  };

  const isEditing = !!editingContestant;
  const isPending = create.isPending || update.isPending;
  const photoLabel = isEditing
    ? "Click, drag & drop, or paste to replace photo"
    : "Click, drag & drop, or paste to upload headshot";

  return (
    <div>
      <AdminUI.TwoCol>
        <div ref={formCardRef}>
        <AdminUI.Card title={isEditing ? "Edit contestant" : "Add contestant"}>
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <AdminUI.FormGroup label="Full name">
              <AdminUI.Input
                placeholder="e.g. Tiyana Kaloko"
                value={contestant.name || ""}
                onChange={(e) =>
                  setContestant((c) => ({ ...c, name: e.target.value }))
                }
              />
            </AdminUI.FormGroup>
            <AdminUI.FormGroup label="Nickname (optional)">
              <AdminUI.Input
                placeholder="Used instead of their first name, e.g. Bubba"
                value={contestant.nickname || ""}
                onChange={(e) =>
                  setContestant((c) => ({ ...c, nickname: e.target.value }))
                }
              />
            </AdminUI.FormGroup>
            <AdminUI.FormGroup label="Icon label">
              <div>
                <AdminUI.Segmented
                  label="Icon label"
                  name="icon-label"
                  options={[
                    { value: "one", label: "First word" },
                    { value: "two", label: "First two words" },
                  ]}
                  value={contestant.firstNameHasSpace ? "two" : "one"}
                  onChange={(choice) => setContestant((c) => ({ ...c, firstNameHasSpace: choice === "two" }))}
                />
              </div>
              <div className="text-xs text-[#888]">
                {contestant.nickname?.trim()
                  ? "The nickname is used instead. "
                  : "Use two words for first names like Thien An. "}
                <span className="font-medium text-[#555]">Icon label: {contestant.name?.trim() || contestant.nickname?.trim() ? getIconLabel(contestant.name ?? "", contestant.firstNameHasSpace, contestant.nickname) : "—"}</span>
              </div>
            </AdminUI.FormGroup>
            {isTraitors && (
              <AdminUI.FormGroup label="Team">
                <div>
                  <AdminUI.Segmented
                    label="Team"
                    name="team"
                    options={TEAM_OPTIONS}
                    value={contestant.team ?? UNKNOWN_TEAM}
                    onChange={(choice) => {
                      const team = choice === UNKNOWN_TEAM ? null : choice;
                      setContestant((c) => ({
                        ...c,
                        team,
                        ...(team !== Teams.TRAITOR && { recruitedEpisodeId: null }),
                      }));
                    }}
                  />
                </div>
                {contestant.team === Teams.TRAITOR && (
                  <AdminUI.Select
                    aria-label="Became a Traitor"
                    value={contestant.recruitedEpisodeId ?? ""}
                    onChange={(e) => setContestant((c) => ({ ...c, recruitedEpisodeId: e.target.value || null }))}
                  >
                    <option value="">Original Traitor (from the start)</option>
                    {episodes.map((e) => (
                      <option key={e.id} value={e.id}>Recruited in episode {e.episodeNumber}</option>
                    ))}
                  </AdminUI.Select>
                )}
                <div className="text-xs text-[#888]">
                  The team they end the game on. A recruited Faithful is a Traitor recruited in that episode. Leave it Unknown until it's revealed.
                </div>
              </AdminUI.FormGroup>
            )}
            <AdminUI.FormGroup label="Photo">
              <div
                tabIndex={0}
                role="button"
                aria-label="Upload headshot: click to browse, drag and drop, or paste an image"
                onClick={() => {
                  if (image == null) fileInputRef.current?.click();
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  if (!isDragging) setIsDragging(true);
                }}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                    setIsDragging(false);
                  }
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDragging(false);
                  handleFile(e.dataTransfer.files?.[0]);
                }}
                style={{
                  border: `1.5px dashed ${isDragging ? "#4f8cff" : "var(--color-border-secondary,#ccc)"}`,
                  borderRadius: 8,
                  padding: "1.25rem",
                  textAlign: "center",
                  cursor: "pointer",
                  display: "block",
                  backgroundColor: isDragging ? "rgba(79,140,255,0.08)" : undefined,
                }}
              >
                {(image == null) ? <>
                  {isEditing ? (
                    <div style={{ display: "flex", justifyContent: "center", marginBottom: 8 }}>
                      <AdminUI.Avatar name={editingContestant.name} photoUrl={editingContestant.photoUrl} size={48} />
                    </div>
                  ) : (
                    <div style={{ fontSize: 20, marginBottom: 6 }}>↑</div>
                  )}
                <p
                  style={{
                    fontSize: 13,
                    color: "var(--color-text-secondary,#888)",
                  }}
                >
                  {photoLabel}
                </p></> : <div>
                    <AvatarEditor
                        ref={editorRef}
                        image={image}
                        width={200} height={200}
                        border={50} borderRadius={125} // Circular mask
                        scale={scale}
                      />
                      <input type="range" min="1" max="8" step="0.01"
        value={scale} onChange={(e) => setScale(parseFloat(e.target.value))} className="w-100"/>
                      <div style={{ display: "flex", justifyContent: "center", gap: 8, marginTop: 8 }}>
                        <AdminUI.SecondaryButton
                          onClick={(e) => {
                            e.stopPropagation();
                            fileInputRef.current?.click();
                          }}
                        >
                          Replace photo
                        </AdminUI.SecondaryButton>
                        <AdminUI.SecondaryButton
                          onClick={(e) => {
                            e.stopPropagation();
                            setImage(null);
                            setScale(1.2);
                            if (fileInputRef.current) fileInputRef.current.value = "";
                          }}
                        >
                          Remove
                        </AdminUI.SecondaryButton>
                      </div>
                  </div>}
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  style={{ display: "none" }}
                  onChange={(e) => handleFile(e.target.files?.[0])}
                />
              </div>
            </AdminUI.FormGroup>
            <AdminUI.PrimaryButton
              onClick={() =>
                handleSubmit()
              }
              disabled={isPending}
            >
              {isEditing
                ? (update.isPending ? "Saving..." : "Save changes")
                : (create.isPending ? "Adding..." : "Add contestant")}
            </AdminUI.PrimaryButton>
            {isEditing && (
              <AdminUI.SecondaryButton onClick={resetForm} disabled={isPending}>
                Cancel
              </AdminUI.SecondaryButton>
            )}
            {(create.isError || update.isError) && <AdminUI.ErrorMsg />}
          </div>
        </AdminUI.Card>
        </div>
        <AdminUI.Card title="All Contestants">
          <div className="admin-scroll-list" data-testid="contestant-list">
            {isLoading && <AdminUI.EmptyState message="Loading..." />}
            {!isLoading && contestants.length === 0 && (
              <AdminUI.EmptyState message="No contestants yet. Add one!" />
            )}
            {contestants.map((c) => {
              return (
                <AdminUI.ListItem
                  key={c.id}
                  left={
                    <>
                      <AdminUI.Avatar name={c.name} photoUrl={c.photoUrl} />
                      <AdminUI.ItemInfo
                        name={c.name}
                        meta={`Season ${currSeason?.seasonNumber ?? "?"}${c.age ? ` · Age ${c.age}` : ""}`}
                      />
                    </>
                  }
                  right={
                    <>
                      {isTraitors && (
                        <AdminUI.Badge
                          label={!c.team ? "Team unknown" : c.team === Teams.TRAITOR ? (c.recruitedEpisodeId ? "Recruited Traitor" : "Traitor") : "Faithful"}
                          variant={c.team === Teams.TRAITOR ? "purple" : "gray"}
                        />
                      )}
                      <AdminUI.Badge
                        label={
                          c.status === "ELIMINATED" ? "Eliminated" : "Active"
                        }
                        variant={c.status === "ELIMINATED" ? "red" : "green"}
                      />
                      <AdminUI.SecondaryButton onClick={() => startEditing(c)}>
                        Edit
                      </AdminUI.SecondaryButton>
                      <AdminUI.DangerButton onClick={() => remove.mutate(c.id)} />
                    </>
                  }
                />
              );
            })}
          </div>
        </AdminUI.Card>
      </AdminUI.TwoCol>
    </div>
  );
};

export default AdminContestants;
