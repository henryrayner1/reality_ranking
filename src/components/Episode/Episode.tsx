import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors } from "@dnd-kit/core";
import { arrayMove, SortableContext, sortableKeyboardCoordinates, verticalListSortingStrategy } from "@dnd-kit/sortable";
import ContestantIcon from "../ContestantIcon/ContestantIcon";
import './Episode.css';
import { type Contestant, type Season, type Show } from "../../utils/Constants";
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
  // Rows the column spans (the inactive placeholder's height). Defaults to
  // the season's roster size; a Traitors Winner card is shorter.
  rowCount?: number;
  // Extra class on the heading cell (e.g. the picked winner's card).
  headingClassName?: string;
  // The parent adds blank padding cells below this column (a Traitors team
  // card), which carry the bottom of the active column's border instead.
  paddedBelow?: boolean;
}

const EpisodeComponent = ({ currEpisode, isActive, activeContestants, eliminatedContestants, onReorder, onActivate, contestants, season, show, rowCount, headingClassName, paddedBelow }: EpisodeComponentProps) => {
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

  const handleDragEnd = (event: any) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;

    const oldIndex = activeContestants.indexOf(active.id);
    const newIndex = activeContestants.indexOf(over.id);
    if (oldIndex < 0 || newIndex < 0) return;
    onReorder(arrayMove(activeContestants, oldIndex, newIndex));
  };
  const headingClass = `episode-heading${headingClassName ? ` ${headingClassName}` : ""}`;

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

  // An active column (being ranked or edited) has a border around its
  // contestant cells, not its heading: every cell draws its left and right
  // edges, the first the top and the last the bottom (see .column-border in
  // RankingComponent.css).
  const firstId = activeContestants[0] ?? eliminatedContestants[0];
  const lastId = eliminatedContestants[eliminatedContestants.length - 1] ?? activeContestants[activeContestants.length - 1];
  const extraClass = (contestantId: string) =>
    ` column-border${contestantId === firstId ? " column-border-top" : ""}${!paddedBelow && contestantId === lastId ? " column-border-bottom" : ""}`;

  const activeCell = (contestantId: string) => (
    <div key={contestantId} className={`cell active-episode active-episode-column${extraClass(contestantId)}`}>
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
  const draggable = (
            <DndContext
              sensors={sensors}
              collisionDetection={closestCenter}
              onDragEnd={(event) => handleDragEnd(event)}
              autoScroll={autoScroll}
            >
              <SortableContext items={activeContestants} strategy={verticalListSortingStrategy}>
                <div className={headingClass}>{heading}</div>
                {activeContestants.map((contestantId) => activeCell(contestantId))}
              </SortableContext>
            </DndContext>
          );

  return isActive ? <>
            {draggable}
            {eliminatedContestants.map((contestantId) => (
                <div key={`${contestantId}-elim`} className={`cell eliminated-episode active-episode-column${extraClass(contestantId)}`}>
                  <ContestantIcon name={getContestantName(contestantId)} photoUrl={getContestantPhotoUrl(contestantId)} id={contestantId} isActive={false} isEliminated={true} season={season} show={show} episodeNumber={currEpisode.episodeNumber}/>
                </div>)
              )}
            </> : <>
                <div className={headingClass}>{heading}</div>
                <div key={`${currEpisode?.id}-empty`} className="cell-default" style={{gridRow: `span ${rowCount ?? season?.contestants?.length}`}} onClick={onActivate}>
                  <img src={plusIcon} alt="Activate Episode" className="add-episode"/>
                </div>
                </>;
};
export default EpisodeComponent;
