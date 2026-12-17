import { render, screen, within } from "@testing-library/react";
import PredictionHistory from "./PredictionHistory";
import type { Contestant, Episode, Prediction, Season } from "../../../utils/Constants";

const contestants: Contestant[] = [
  { id: "a", name: "Alice Smith", seasonId: "se1" },
  { id: "b", name: "Bob Jones", seasonId: "se1" },
  { id: "c", name: "Cara Lee", seasonId: "se1" },
];
const season = { id: "se1", showId: "s1", seasonNumber: 1, contestants } as Season;
const elim = (contestantId: string, placement: number | null = null) => ({ id: contestantId, episodeId: "", contestantId, eliminationType: "ELIMINATED", placement });

const episodes = [
  { id: "e4", episodeNumber: 4, seasonId: "se1", isFinale: true, eliminations: [elim("b", 1), elim("c", 2)] },
  { id: "e3", episodeNumber: 3, seasonId: "se1", eliminationCount: 0, eliminations: [] },
  { id: "e2", episodeNumber: 2, seasonId: "se1", eliminations: [] },
  { id: "e1", episodeNumber: 1, seasonId: "se1", eliminations: [elim("a")] },
] as unknown as Episode[];

const predictions = new Map<string, Prediction>([
  ["e1", { id: "p1", episodeId: "e1", contestantIds: ["b"], updatedAt: "" }],
  ["e4", { id: "p4", episodeId: "e4", contestantIds: ["b", "c"], updatedAt: "" }],
]);

const rowFor = (heading: string) => screen.getByText(heading).closest("li") as HTMLElement;

describe("PredictionHistory", () => {
  it("marks a wrong pick and shows who actually left", () => {
    render(<PredictionHistory episodes={episodes} predictionsByEpisode={predictions} season={season} loggedIn />);
    const row = rowFor("Episode 1");
    expect(within(row).getByLabelText("Wrong")).toBeInTheDocument();
    expect(within(row).getByAltText("Alice Smith")).toBeInTheDocument();
  });

  it("shows pending, no-elimination and missing-prediction states", () => {
    render(<PredictionHistory episodes={episodes} predictionsByEpisode={predictions} season={season} loggedIn />);
    expect(within(rowFor("Episode 2")).getByText("Results pending")).toBeInTheDocument();
    expect(within(rowFor("Episode 2")).getByText("No prediction")).toBeInTheDocument();
    expect(within(rowFor("Episode 3")).getByText("No elimination")).toBeInTheDocument();
  });

  it("scores a finale prediction by placement", () => {
    render(<PredictionHistory episodes={episodes} predictionsByEpisode={predictions} season={season} loggedIn />);
    const row = rowFor("Episode 4");
    expect(within(row).getAllByLabelText("Correct")).toHaveLength(2);
    // The winner's chip already says "Winner", so there's no separate caption.
    expect(within(row).queryByText(/^Winner:/)).not.toBeInTheDocument();
  });

  it("labels co-runners-up 2nd/3rd and accepts either place for them", () => {
    const tied = [
      { id: "e9", episodeNumber: 9, seasonId: "se1", isFinale: true, eliminations: [elim("a", 1), elim("b", 2), elim("c", 2)] },
    ] as unknown as Episode[];
    const picks = new Map<string, Prediction>([
      ["e9", { id: "p9", episodeId: "e9", contestantIds: ["a", "c", "b"], updatedAt: "" }],
    ]);
    render(<PredictionHistory episodes={tied} predictionsByEpisode={picks} season={season} loggedIn />);
    const row = rowFor("Episode 9");
    expect(within(row).getAllByLabelText("Correct")).toHaveLength(3);
    // The real results say 2nd/3rd; the predicted order keeps plain places.
    expect(within(row).getAllByText("2nd/3rd")).toHaveLength(2);
    expect(within(row).getByText("3rd")).toBeInTheDocument();
  });

  it("hides the user's picks when logged out", () => {
    render(<PredictionHistory episodes={episodes} predictionsByEpisode={new Map()} season={season} loggedIn={false} />);
    expect(screen.queryByText("Your pick")).not.toBeInTheDocument();
    expect(screen.getAllByText("Eliminated").length).toBeGreaterThan(0);
  });

  describe("The Traitors' finale", () => {
    const traitorsSeason = {
      ...season,
      contestants: [
        { ...contestants[0], team: "FAITHFUL" },
        { ...contestants[1], team: "FAITHFUL" },
        { ...contestants[2], team: "TRAITOR" },
      ],
    } as Season;
    const finale = [
      { id: "e4", episodeNumber: 4, seasonId: "se1", isFinale: true, eliminations: [elim("a", 1), elim("b", 1), elim("c")] },
    ] as unknown as Episode[];
    const show = { id: "s1", name: "The Traitors", format: "TRAITORS" as const };

    it("marks a correct team pick and names the winning team", () => {
      const picks = new Map<string, Prediction>([["e4", { id: "p", episodeId: "e4", contestantIds: [], team: "FAITHFUL", updatedAt: "" }]]);
      render(<PredictionHistory episodes={finale} predictionsByEpisode={picks} season={traitorsSeason} show={show} loggedIn />);
      const row = rowFor("Episode 4");
      expect(within(row).getByText("Your pick")).toBeInTheDocument();
      expect(within(row).getByLabelText("Correct")).toBeInTheDocument();
      expect(within(row).getByText("Winners: the Faithfuls")).toBeInTheDocument();
    });

    it("marks a wrong team pick", () => {
      const picks = new Map<string, Prediction>([["e4", { id: "p", episodeId: "e4", contestantIds: [], team: "TRAITOR", updatedAt: "" }]]);
      render(<PredictionHistory episodes={finale} predictionsByEpisode={picks} season={traitorsSeason} show={show} loggedIn />);
      expect(within(rowFor("Episode 4")).getByLabelText("Wrong")).toBeInTheDocument();
    });

    it("doesn't count an old placement-order prediction as a team pick", () => {
      const picks = new Map<string, Prediction>([["e4", { id: "p", episodeId: "e4", contestantIds: ["a", "b", "c"], updatedAt: "" }]]);
      render(<PredictionHistory episodes={finale} predictionsByEpisode={picks} season={traitorsSeason} show={show} loggedIn />);
      expect(within(rowFor("Episode 4")).getByText("No prediction")).toBeInTheDocument();
    });
  });

  describe("The Traitors' pre-season picks", () => {
    const pre = [{ id: "pre", episodeNumber: 0, seasonId: "se1", isPreSeason: true, eliminations: [] }] as unknown as Episode[];
    const picks = new Map<string, Prediction>([["pre", { id: "p", episodeId: "pre", contestantIds: ["a", "c"], updatedAt: "" }]]);
    const show = { id: "s1", name: "The Traitors", format: "TRAITORS" as const };

    it("marks each pick against the original Traitors (recruits don't count)", () => {
      const revealed = {
        ...season,
        contestants: [
          { ...contestants[0], team: "TRAITOR" },
          { ...contestants[1], team: "FAITHFUL" },
          { ...contestants[2], team: "TRAITOR", recruitedEpisodeId: "e3" },
        ],
      } as Season;
      render(<PredictionHistory episodes={pre} predictionsByEpisode={picks} season={revealed} show={show} loggedIn />);
      const row = rowFor("Episode 1");
      expect(within(row).getByText("Your Traitor picks")).toBeInTheDocument();
      expect(within(row).getByLabelText("Correct")).toBeInTheDocument();
      expect(within(row).getByLabelText("Wrong")).toBeInTheDocument();
      const traitors = within(row).getByText("Traitors").parentElement as HTMLElement;
      expect(within(traitors).getByText("Alice")).toBeInTheDocument();
      expect(within(traitors).queryByText("Cara")).not.toBeInTheDocument();
    });

    it("has no marks until the teams are set", () => {
      render(<PredictionHistory episodes={pre} predictionsByEpisode={picks} season={season} show={show} loggedIn />);
      const row = rowFor("Episode 1");
      expect(within(row).getByText("Not revealed yet")).toBeInTheDocument();
      expect(within(row).queryByLabelText("Correct")).not.toBeInTheDocument();
      expect(within(row).queryByLabelText("Wrong")).not.toBeInTheDocument();
    });
  });

  it("judges The Traitors' murder and banishment picks by how each player left", () => {
    const traitorsEp = [{
      id: "t5", episodeNumber: 5, seasonId: "se1",
      eliminations: [
        { id: "x", episodeId: "t5", contestantId: "a", eliminationType: "MURDERED", placement: null },
        { id: "y", episodeId: "t5", contestantId: "b", eliminationType: "BANISHED", placement: null },
      ],
    }] as unknown as Episode[];
    // Right people, wrong way round for Bob: picked to be murdered, was banished.
    const picks = new Map<string, Prediction>([["t5", { id: "p", episodeId: "t5", contestantIds: ["a", "b"], murderIds: ["b"], updatedAt: "" }]]);
    render(<PredictionHistory episodes={traitorsEp} predictionsByEpisode={picks} season={season} show={{ id: "s1", name: "T", format: "TRAITORS" }} loggedIn />);
    const row = rowFor("Episode 5");
    expect(within(row).getAllByLabelText("Wrong")).toHaveLength(2);
    expect(within(row).getByText("Murder")).toBeInTheDocument();
    expect(within(row).getByText("Banish")).toBeInTheDocument();
    expect(within(row).getByText("Murdered")).toBeInTheDocument();
    expect(within(row).getByText("Banished")).toBeInTheDocument();
  });
});
