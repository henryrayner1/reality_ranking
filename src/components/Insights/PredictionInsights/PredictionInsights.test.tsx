import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import PredictionInsights from "./PredictionInsights";
import type { PredictionInsightsEpisode, Season, Show } from "../../../utils/Constants";

const past = (days: number) => new Date(Date.now() - days * 86400000).toISOString();
const elim = (contestantId: string, placement: number | null = null) => ({ id: contestantId, episodeId: "", contestantId, eliminationType: "ELIMINATED", placement });

const contestants = ["Ann Ash", "Bea Bell", "Cal Cole", "Dee Dunn", "Eve Eng"].map((name, i) => ({
  id: "abcde"[i],
  name,
  seasonId: "se1",
}));

const season = {
  id: "se1", showId: "s1", seasonNumber: 1, contestants,
  episodes: [
    { id: "e1", episodeNumber: 1, seasonId: "se1", airDate: past(14), eliminations: [elim("a")] },
    { id: "e2", episodeNumber: 2, seasonId: "se1", airDate: past(7), eliminationCount: 0, eliminations: [] },
    { id: "e3", episodeNumber: 3, seasonId: "se1", airDate: past(1), isFinale: true, eliminations: [elim("c", 1), elim("b", 2)] },
  ],
} as unknown as Season;
const show: Show = { id: "s1", name: "Survivor" };

const insights: PredictionInsightsEpisode[] = [
  { episodeId: "e1", episodeNumber: 1, isFinale: false, predictorCount: 4, votes: { a: 2, b: 2 } },
  { episodeId: "e3", episodeNumber: 3, isFinale: true, predictorCount: 2, votes: { c: 2 }, placementVotes: { c: [2], b: [0, 1, 1], d: [0, 1, 0, 1], e: [0, 0, 1, 1] } },
];

const rowFor = (heading: string) => screen.getByText(heading).closest("li") as HTMLElement;

const renderView = (data = insights) =>
  render(<PredictionInsights currSeason={season} currShow={show} insights={data} loadingFlag={false} />);

describe("PredictionInsights", () => {
  it("shows every contestant tied for most predicted with their percentage", () => {
    renderView();
    const row = rowFor("Episode 1");
    const most = within(row).getByText("Most predicted to go home").parentElement as HTMLElement;
    expect(within(most).getByText("Ann")).toBeInTheDocument();
    expect(within(most).getByText("Bea")).toBeInTheDocument();
    expect(within(most).getAllByText("50%")).toHaveLength(2);
  });

  it("shows the top three bars and the rest in the View all modal", async () => {
    const user = userEvent.setup();
    renderView();
    const row = rowFor("Episode 1");
    expect(within(row).getAllByRole("meter")).toHaveLength(3);
    await user.click(within(row).getByRole("button", { name: "View all" }));
    expect(screen.getByText("Episode 1: predicted to go home")).toBeInTheDocument();
    // All five contestants were still in going into episode 1.
    const modalBody = document.querySelector(".insights-view-all-body") as HTMLElement;
    expect(within(modalBody).getAllByRole("meter")).toHaveLength(5);
  });

  it("labels the finale as predicted to win and counts predictors", () => {
    renderView();
    const row = rowFor("Episode 3");
    expect(within(row).getByText("Most predicted to win")).toBeInTheDocument();
    expect(within(row).getByText("Final results")).toBeInTheDocument();
    expect(within(row).getByText("2 predictions")).toBeInTheDocument();
  });

  it("shows the finale's consensus predicted order, with everyone in View all", async () => {
    const user = userEvent.setup();
    renderView();
    const row = rowFor("Episode 3");
    const order = within(row).getByText("Predicted final order").parentElement as HTMLElement;
    // c avg 1, b avg 2.5, d avg 3, e avg 3.5 (only top three shown).
    expect(within(order).getByText("1. Cal")).toBeInTheDocument();
    expect(within(order).getByText("2. Bea")).toBeInTheDocument();
    expect(within(order).getByText("avg 2.5")).toBeInTheDocument();
    expect(within(order).getByText("3. Dee")).toBeInTheDocument();
    expect(within(order).queryByText("4. Eve")).not.toBeInTheDocument();
    await user.click(within(row).getByRole("button", { name: "View all" }));
    expect(screen.getByText("Episode 3: predicted final order")).toBeInTheDocument();
    const modalBody = document.querySelector(".insights-view-all-body") as HTMLElement;
    expect(within(modalBody).getByText("4. Eve")).toBeInTheDocument();
  });

  it("marks aired episodes nobody predicted, and no-elimination episodes", () => {
    renderView();
    const row = rowFor("Episode 2");
    expect(within(row).getAllByText("No predictions")).toHaveLength(2);
    expect(within(row).getByText("No elimination")).toBeInTheDocument();
  });

  it("shows an empty state with no predictions at all", () => {
    renderView([]);
    expect(screen.getByText(/No predictions yet/)).toBeInTheDocument();
  });

  it("uses full names on Display full name shows", () => {
    render(<PredictionInsights currSeason={season} currShow={{ ...show, displayFullName: true }} insights={insights} loadingFlag={false} />);
    expect(within(rowFor("Episode 1")).getAllByText("Ann Ash").length).toBeGreaterThan(0);
  });

  it("shows a Traitors finale as Faithfuls vs Traitors shares", () => {
    const traitorsSeason = {
      ...season,
      contestants: contestants.map((c) => ({ ...c, team: c.id === "b" ? "TRAITOR" : "FAITHFUL" })),
    } as unknown as Season;
    const data: PredictionInsightsEpisode[] = [
      { episodeId: "e3", episodeNumber: 3, isFinale: true, predictorCount: 4, votes: {}, teamVotes: { FAITHFUL: 1, TRAITOR: 3 } },
    ];
    render(<PredictionInsights currSeason={traitorsSeason} currShow={{ ...show, format: "TRAITORS" }} insights={data} loadingFlag={false} />);
    const row = rowFor("Episode 3");
    const most = within(row).getByText("Most predicted to win").parentElement as HTMLElement;
    expect(within(most).getByText("Traitors")).toBeInTheDocument();
    expect(within(most).getByText("75%")).toBeInTheDocument();
    expect(within(row).getByText("Predicted winning team")).toBeInTheDocument();
    expect(within(row).getByRole("img", { name: "Faithfuls 25%, Traitors 75%" })).toBeInTheDocument();
    // Cal (placement 1) was a Faithful.
    expect(within(row).getByText("Winners: the Faithfuls")).toBeInTheDocument();
    expect(within(row).queryByRole("button", { name: "View all" })).not.toBeInTheDocument();
  });

  it("shows the Traitors' pre-season picks once pre-season has closed", () => {
    const traitorsSeason = {
      ...season,
      startDate: past(30),
      contestants: contestants.map((c) => ({ ...c, team: c.id === "a" || c.id === "b" ? "TRAITOR" : "FAITHFUL" })),
      episodes: [{ id: "pre", episodeNumber: 0, seasonId: "se1", isPreSeason: true, eliminationCount: 2, eliminations: [] }, ...(season.episodes ?? [])],
    } as unknown as Season;
    const data: PredictionInsightsEpisode[] = [
      { episodeId: "pre", episodeNumber: 0, isFinale: false, isPreSeason: true, predictorCount: 4, votes: { a: 3, c: 3, d: 1, b: 1 } },
    ];
    render(<PredictionInsights currSeason={traitorsSeason} currShow={{ ...show, format: "TRAITORS" }} insights={data} loadingFlag={false} />);
    const row = rowFor("Episode 1");
    const most = within(row).getByText("Most predicted Traitors").parentElement as HTMLElement;
    expect(within(most).getByText("Ann")).toBeInTheDocument();
    expect(within(most).getByText("Cal")).toBeInTheDocument();
    expect(within(most).queryByText("Dee")).not.toBeInTheDocument();
    const actual = within(row).getByText("Traitors").parentElement as HTMLElement;
    expect(within(actual).getByText("Ann")).toBeInTheDocument();
    expect(within(actual).getByText("Bea")).toBeInTheDocument();
  });

  it("ranks The Traitors' murder and banishment picks separately", () => {
    const traitorsSeason = {
      ...season,
      episodes: [{ id: "e1", episodeNumber: 1, seasonId: "se1", airDate: past(14), eliminations: [] },
        { id: "e2", episodeNumber: 2, seasonId: "se1", airDate: past(7), eliminationCount: 2, murderCount: 1, eliminations: [] }],
    } as unknown as Season;
    const data: PredictionInsightsEpisode[] = [
      { episodeId: "e2", episodeNumber: 2, isFinale: false, predictorCount: 4, votes: { a: 4, b: 3, c: 1 }, murderVotes: { a: 3, b: 1 } },
    ];
    render(<PredictionInsights currSeason={traitorsSeason} currShow={{ ...show, format: "TRAITORS" }} insights={data} loadingFlag={false} />);
    const row = rowFor("Episode 2");
    const murdered = within(row).getByText("Most predicted to be murdered").parentElement as HTMLElement;
    expect(within(murdered).getByText("Ann")).toBeInTheDocument();
    expect(within(murdered).getByText("75%")).toBeInTheDocument();
    const banished = within(row).getByText("Most predicted to be banished").parentElement as HTMLElement;
    expect(within(banished).getByText("Bea")).toBeInTheDocument();
    expect(within(banished).getByText("50%")).toBeInTheDocument();
  });
});
