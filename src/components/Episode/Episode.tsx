import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors } from "@dnd-kit/core";
import { arrayMove, SortableContext, sortableKeyboardCoordinates, verticalListSortingStrategy } from "@dnd-kit/sortable";
import ContestantIcon from "../ContestantIcon/ContestantIcon";
import './Episode.css';
import { type Contestant, type Season, type Show, type Team } from "../../utils/Constants";
import { formatEpisodeHeading } from "../../utils/episodeRankability";
import plusIcon from "../../assets/plus-circle.svg";

interface EpisodeComponentProps {
  currEpisode: { id: string; episodeNumber: number };
  isActive: boolean;
  // Owned by the parent (not local state) so a mid-drag order survives the
  // component staying mounted but toggling inactive/active again — e.g.
  // switching between the Favorite/Winner tabs, which no longer resets it.
  activeContestants: string[];
  eliminatedContestants: string[];
  onReorder: (newOrder: string[]) => void;
  onActivate: () => void;
  contestants: Contestant[];
  season: Season;
  show?: Show;
  // The Traitors' Winner ranking: the column's players split into two teams,
  // top group first (the picked winner). Each group is its own sortable list,
  // so nobody can be dragged into the other team; onReorder still gets the
  // whole column's order (the groups one after the other).
  teamGroups?: { team: Team; ids: string[] }[];
}

const EpisodeComponent = ({ currEpisode, isActive, activeContestants, eliminatedContestants, onReorder, onActivate, contestants, season, show, teamGroups }: EpisodeComponentProps) => {
  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );

  const getContestantName = (contestantId: string) =>
    contestants.find(c => c.id === contestantId)?.name ?? "";

  const getContestantPhotoUrl = (contestantId: string) =>
    contestants.find(c => c.id === contestantId)?.photoUrl;

  const heading = currEpisode ? formatEpisodeHeading(currEpisode.episodeNumber) : "";

  // `list` is the sortable list the drag happened in: the whole column, or
  // one team's group.
  const handleDragEnd = (event: any, list: string[] = activeContestants, group?: Team) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;

    const oldIndex = list.indexOf(active.id);
    const newIndex = list.indexOf(over.id);
    if (oldIndex < 0 || newIndex < 0) return;
    const moved = arrayMove(list, oldIndex, newIndex);
    onReorder(group && teamGroups ? teamGroups.flatMap((g) => (g.team === group ? moved : g.ids)) : moved);
  };

  const autoScroll = {
    // .ranking-grid sets overflow-x: auto (for horizontal episode scrolling),
    // which also makes it a vertical auto-scroll candidate to dnd-kit even
    // though overflow-y is hidden and it's never meant to scroll vertically.
    // Programmatically scrolling it there triggers a layout feedback loop
    // where scrollHeight keeps growing on every tick, so the drag "scrolls"
    // into ever-expanding empty space with no real content. Restrict
    // auto-scroll to the real page instead.
    canScroll: (element: Element) => element === document.scrollingElement,
  };

  const activeCell = (contestantId: string, team?: Team) => (
    <div
      key={contestantId}
      className={`cell active-episode active-episode-column${team ? ` team-group team-group-${team.toLowerCase()}` : ""}`}
    >
      <ContestantIcon name={getContestantName(contestantId)} photoUrl={getContestantPhotoUrl(contestantId)} id={contestantId} isActive={true} isEliminated={false} season={season} show={show} episodeNumber={currEpisode.episodeNumber}/>
    </div>
  );

  // Raw grid items, not wrapped in a div with an explicit gridRow span —
  // matching InsightsRankingTable's pattern. DndContext/SortableContext don't
  // render any DOM element of their own (just context providers), so cells
  // still end up as direct children of .ranking-grid. A wrapping div here
  // would make every cell just a normal-flow child of one spanning grid item,
  // which stops each cell's own height from being able to grow its row's 1fr
  // track — every cell got silently squashed down to whatever the rank
  // column's plain number cells needed.
  // One DndContext per team keeps each group's drags inside it. Like the
  // single list, these render no DOM of their own.
  const draggable = teamGroups ? <>
            <div className="episode-heading">{heading}</div>
            {teamGroups.map((group) => (
              <DndContext
                key={group.team}
                sensors={sensors}
                collisionDetection={closestCenter}
                onDragEnd={(event) => handleDragEnd(event, group.ids, group.team)}
                autoScroll={autoScroll}
              >
                <SortableContext items={group.ids} strategy={verticalListSortingStrategy}>
                  {group.ids.map((contestantId) => activeCell(contestantId, group.team))}
                </SortableContext>
              </DndContext>
            ))}
          </> : (
            <DndContext
              sensors={sensors}
              collisionDetection={closestCenter}
              onDragEnd={(event) => handleDragEnd(event)}
              autoScroll={autoScroll}
            >
              <SortableContext items={activeContestants} strategy={verticalListSortingStrategy}>
                <div className="episode-heading">{heading}</div>
                {activeContestants.map((contestantId) => activeCell(contestantId))}
              </SortableContext>
            </DndContext>
          );

  return isActive ? <>
            {draggable}
            {eliminatedContestants.map((contestantId) => (
                <div key={`${contestantId}-elim`} className="cell eliminated-episode active-episode-column">
                  <ContestantIcon name={getContestantName(contestantId)} photoUrl={getContestantPhotoUrl(contestantId)} id={contestantId} isActive={false} isEliminated={true} season={season} show={show} episodeNumber={currEpisode.episodeNumber}/>
                </div>)
              )}
            </> : <>
                <div className="episode-heading">{heading}</div>
                <div key={`${currEpisode?.id}-empty`} className="cell-default" style={{gridRow: `span ${season?.contestants?.length}`}} onClick={onActivate}>
                  <img src={plusIcon} alt="Activate Episode" className="add-episode"/>
                </div>
                </>;
};
export default EpisodeComponent;
