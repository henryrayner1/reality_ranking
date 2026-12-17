import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import InsightsRankingTable from "./InsightsRankingTable";
import type { Contestant, EliminationEntry, InsightsResponse, Season, Show } from "../../../utils/Constants";

const show: Show = { id: "show1", name: "Survivor" };

const makeContestant = (id: string, name: string, status: Contestant["status"] = "ACTIVE"): Contestant => ({
  id,
  name,
  seasonId: "se1",
  status,
});

const season: Season = {
  id: "se1",
  showId: "show1",
  seasonNumber: 1,
  contestants: [
    makeContestant("c1", "Alice"),
    makeContestant("c2", "Bob"),
    makeContestant("c3", "Carol", "ELIMINATED"),
  ],
};

const emptyInsights: InsightsResponse = { seasonId: "se1", type: "FAVORITE", episodes: [], overall: [] };

const baseProps = {
  currShow: show,
  eliminations: [] as EliminationEntry[],
  rankingType: "FAVORITE" as const,
  setRankingType: () => {},
  loadingFlag: false,
};

describe("InsightsRankingTable", () => {
  it("shows a loading state while loadingFlag is set", () => {
    const { container } = render(
      <InsightsRankingTable {...baseProps} currSeason={season} favoriteInsights={emptyInsights} winnerInsights={emptyInsights} loadingFlag />
    );
    expect(container.querySelector(".page-loading")).toBeInTheDocument();
  });

  it("shows a placeholder, not a spinner, when the show has no seasons", () => {
    const { container } = render(
      <InsightsRankingTable {...baseProps} currSeason={null} favoriteInsights={null} winnerInsights={null} />
    );
    expect(container.querySelector(".page-loading")).not.toBeInTheDocument();
    expect(screen.getByText("No contestants have been added to this season yet.")).toBeInTheDocument();
  });

  it("shows a placeholder when the season has no contestants", () => {
    render(
      <InsightsRankingTable
        {...baseProps}
        currSeason={{ ...season, contestants: [] }}
        favoriteInsights={emptyInsights}
        winnerInsights={emptyInsights}
      />
    );
    expect(screen.getByText("No contestants have been added to this season yet.")).toBeInTheDocument();
  });

  it("shows a placeholder when no rankings have been submitted yet", () => {
    render(
      <InsightsRankingTable {...baseProps} currSeason={season} favoriteInsights={emptyInsights} winnerInsights={emptyInsights} />
    );
    expect(screen.getByText("No rankings have been submitted for this season yet.")).toBeInTheDocument();
  });

  it("orders contestants by average position ascending, appends eliminated-with-no-data, then blanks", () => {
    const favoriteInsights: InsightsResponse = {
      seasonId: "se1",
      type: "FAVORITE",
      episodes: [
        {
          episodeId: "e1",
          episodeNumber: 1,
          contestantAverages: [
            { contestantId: "c2", averagePosition: 1 },
            { contestantId: "c1", averagePosition: 2 },
          ],
        },
      ],
      overall: [],
    };
    const eliminations: EliminationEntry[] = [
      { id: "el1", episodeId: "e1", contestantId: "c3", eliminationType: "ELIMINATED", episode: { id: "e1", episodeNumber: 1, seasonId: "se1" } } as any,
    ];

    const { container } = render(
      <InsightsRankingTable
        {...baseProps}
        currSeason={season}
        eliminations={eliminations}
        favoriteInsights={favoriteInsights}
        winnerInsights={emptyInsights}
      />
    );

    // Only the first 3 ".insights-cell" divs belong to the single episode
    // column — the rest belong to the (blank) spacer and overall columns.
    const episodeColumnCells = Array.from(container.querySelectorAll(".insights-cell")).slice(0, 3);
    const names = episodeColumnCells.map((cell) => cell.textContent);
    // Bob (avg 1) first, Alice (avg 2) second, Carol (eliminated, no data,
    // backfilled) third — matches rowCount=3 with no blank cells needed.
    expect(names).toEqual(["BOB", "ALICE", "CAROL"]);
  });

  it("keeps a contestant in colour in Favorite the episode they go home, but greys them in Winner", () => {
    // Carol went home in episode 1 and was ranked last there (the insights
    // endpoint ranks anyone leaving last if a ranking leaves them out).
    const insightsFor = (type: "FAVORITE" | "WINNER"): InsightsResponse => ({
      seasonId: "se1",
      type,
      episodes: [{
        episodeId: "e1",
        episodeNumber: 1,
        contestantAverages: [
          { contestantId: "c2", averagePosition: 1 },
          { contestantId: "c1", averagePosition: 2 },
          { contestantId: "c3", averagePosition: 3 },
        ],
      }],
      overall: [],
    });
    const eliminations: EliminationEntry[] = [
      { id: "el1", episodeId: "e1", contestantId: "c3", eliminationType: "ELIMINATED", episode: { episodeNumber: 1 } },
    ];
    const carolInEpisode1 = (container: HTMLElement) =>
      (Array.from(container.querySelectorAll(".insights-cell")).slice(0, 3)[2].querySelector("img") as HTMLElement);

    const favorite = render(
      <InsightsRankingTable {...baseProps} currSeason={season} eliminations={eliminations} favoriteInsights={insightsFor("FAVORITE")} winnerInsights={insightsFor("WINNER")} />
    );
    expect(carolInEpisode1(favorite.container).style.filter).toBe("");
    favorite.unmount();

    const winner = render(
      <InsightsRankingTable {...baseProps} rankingType="WINNER" currSeason={season} eliminations={eliminations} favoriteInsights={insightsFor("FAVORITE")} winnerInsights={insightsFor("WINNER")} />
    );
    expect(carolInEpisode1(winner.container).style.filter).toBe("grayscale(100%)");
  });

  it("adds an unranked finale column with placed finalists on top, in colour", () => {
    // Episode 1 was ranked; nobody could rank the episode 2 finale, where Bob
    // won, Alice came 2nd and Carol was eliminated without a placement.
    const favoriteInsights: InsightsResponse = {
      seasonId: "se1",
      type: "FAVORITE",
      episodes: [{
        episodeId: "ep1",
        episodeNumber: 1,
        contestantAverages: [
          { contestantId: "c3", averagePosition: 1 },
          { contestantId: "c1", averagePosition: 2 },
          { contestantId: "c2", averagePosition: 3 },
        ],
      }],
      overall: [],
    };
    const eliminations = [
      { id: "x1", episodeId: "ep2", contestantId: "c2", eliminationType: "WINNER", placement: 1, episode: { episodeNumber: 2 } },
      { id: "x2", episodeId: "ep2", contestantId: "c1", eliminationType: "RUNNER_UP", placement: 2, episode: { episodeNumber: 2 } },
      { id: "x3", episodeId: "ep2", contestantId: "c3", eliminationType: "ELIMINATED", placement: null, episode: { episodeNumber: 2 } },
    ] as EliminationEntry[];
    const { container } = render(
      <InsightsRankingTable {...baseProps} eliminations={eliminations} currSeason={season} favoriteInsights={favoriteInsights} winnerInsights={emptyInsights} />
    );

    const headings = Array.from(container.querySelectorAll(".insights-episode-heading")).map((h) => h.textContent);
    expect(headings).toContain("2");
    // Cells 3-5 are the finale column (cells 0-2 are episode 1).
    const finaleCells = Array.from(container.querySelectorAll(".insights-cell")).slice(3, 6);
    expect(finaleCells.map((cell) => cell.querySelector(".contestant-icon p:last-child")?.textContent)).toEqual(["BOB", "ALICE", "CAROL"]);
    expect(finaleCells[0].querySelector(".placement-label")?.textContent).toBe("Winner");
    expect(finaleCells[1].querySelector(".placement-label")?.textContent).toBe("2nd");
    expect(finaleCells[0].querySelector("img")).not.toHaveStyle({ filter: "grayscale(100%)" });
    expect(finaleCells[2].querySelector("img")).toHaveStyle({ filter: "grayscale(100%)" });
  });

  it("orders the finale column by result, not by the last ranked episode's averages", () => {
    // Like Survivor 51: Tia went home in episode 1 but was still ranked there
    // (Favorite), between Ann and Ben, who both went home in the episode 2
    // finale without a placement. The finale column must not keep Tia between them.
    const finaleSeason: Season = {
      ...season,
      contestants: [makeContestant("w", "Wes"), makeContestant("a", "Ann"), makeContestant("t", "Tia"), makeContestant("b", "Ben")],
    };
    const favoriteInsights: InsightsResponse = {
      seasonId: "se1",
      type: "FAVORITE",
      episodes: [{
        episodeId: "ep1",
        episodeNumber: 1,
        contestantAverages: [
          { contestantId: "w", averagePosition: 1 },
          { contestantId: "a", averagePosition: 2 },
          { contestantId: "t", averagePosition: 3 },
          { contestantId: "b", averagePosition: 4 },
        ],
      }],
      overall: [],
    };
    const eliminations = [
      { id: "x0", episodeId: "ep1", contestantId: "t", eliminationType: "ELIMINATED", placement: null, episode: { episodeNumber: 1 } },
      { id: "x1", episodeId: "ep2", contestantId: "w", eliminationType: "WINNER", placement: 1, episode: { episodeNumber: 2 } },
      { id: "x2", episodeId: "ep2", contestantId: "b", eliminationType: "ELIMINATED", placement: null, episode: { episodeNumber: 2 } },
      { id: "x3", episodeId: "ep2", contestantId: "a", eliminationType: "ELIMINATED", placement: null, episode: { episodeNumber: 2 } },
    ] as EliminationEntry[];
    const { container } = render(
      <InsightsRankingTable {...baseProps} eliminations={eliminations} currSeason={finaleSeason} favoriteInsights={favoriteInsights} winnerInsights={emptyInsights} />
    );

    // Cells 4-7 are the finale column (cells 0-3 are episode 1).
    const finaleCells = Array.from(container.querySelectorAll(".insights-cell")).slice(4, 8);
    expect(finaleCells.map((cell) => cell.querySelector(".contestant-icon p:last-child")?.textContent)).toEqual(["WES", "ANN", "BEN", "TIA"]);
    finaleCells.slice(1).forEach((cell) => expect(cell.querySelector("img")).toHaveStyle({ filter: "grayscale(100%)" }));
  });

  it("switches rank type tabs", async () => {
    const user = userEvent.setup();
    const setRankingType = vi.fn();
    render(
      <InsightsRankingTable
        {...baseProps}
        currSeason={season}
        favoriteInsights={emptyInsights}
        winnerInsights={emptyInsights}
        setRankingType={setRankingType}
      />
    );
    await user.click(screen.getByText("Winner"));
    expect(setRankingType).toHaveBeenCalledWith("WINNER");
  });

  it("adds the predicted winning team per episode under a Traitors show's Winner table", () => {
    const winner: InsightsResponse = {
      seasonId: "se1",
      type: "WINNER",
      episodes: [
        { episodeId: "e1", episodeNumber: 1, contestantAverages: [{ contestantId: "c1", averagePosition: 1 }], teamVotes: { FAITHFUL: 3, TRAITOR: 1 } },
      ],
      overall: [{ contestantId: "c1", overallAveragePosition: 1 }],
    };
    const traitors = { ...show, format: "TRAITORS" as const };
    const { unmount } = render(
      <InsightsRankingTable {...baseProps} currShow={traitors} rankingType="WINNER" currSeason={season} favoriteInsights={emptyInsights} winnerInsights={winner} />
    );
    expect(screen.getByText("Predicted winning team, by episode")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Faithfuls 75%, Traitors 25%" })).toBeInTheDocument();
    unmount();

    // Not on other shows.
    render(
      <InsightsRankingTable {...baseProps} rankingType="WINNER" currSeason={season} favoriteInsights={emptyInsights} winnerInsights={winner} />
    );
    expect(screen.queryByText("Predicted winning team, by episode")).not.toBeInTheDocument();
  });
});
