import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "../../../test/renderWithProviders";
import Predictions from "./Predictions";
import * as util from "../../../utils/util";

const loggedInUser = { id: "u1", email: "u@example.com", accountType: "USER" };
const future = () => new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString();
const past = () => new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString();

const makeShows = (overrides: Record<string, unknown> = {}, episodes?: unknown[]) => [
  {
    id: "s1",
    name: "Survivor",
    rankingMode: "EPISODE",
    ...overrides,
    seasons: [
      {
        id: "se1",
        showId: "s1",
        seasonNumber: 1,
        contestants: [
          { id: "a", name: "Alice Smith", seasonId: "se1" },
          { id: "b", name: "Bob Jones", seasonId: "se1" },
        ],
        episodes: episodes ?? [
          { id: "e1", episodeNumber: 1, seasonId: "se1", airDate: past(), eliminationCount: 1, eliminations: [] },
          { id: "e2", episodeNumber: 2, seasonId: "se1", airDate: future(), eliminationCount: 1, eliminations: [] },
        ],
      },
    ],
  },
];

const renderPage = (route = "/predictions/survivor", preloadedState: any = { user: { value: loggedInUser } }) =>
  renderWithProviders(<Predictions />, {
    route,
    routePath: route === "/predictions" ? "/predictions" : "/predictions/:showSlug",
    preloadedState,
  });

describe("Predictions", () => {
  beforeEach(() => {
    vi.spyOn(util, "getShows").mockResolvedValue(makeShows() as any);
    vi.spyOn(util, "getMyPredictions").mockResolvedValue([]);
  });

  afterEach(() => vi.restoreAllMocks());

  it("shows the loading circle, not an empty show dropdown, while the show list loads", () => {
    // Never resolves, like a backend still cold-starting.
    vi.spyOn(util, "getShows").mockReturnValue(new Promise(() => {}));
    for (const route of ["/predictions", "/predictions/survivor"]) {
      const { container, unmount } = renderPage(route);
      expect(container.querySelector(".loading-circle")).toBeInTheDocument();
      expect(screen.queryByText("Show:")).not.toBeInTheDocument();
      expect(screen.queryByText("Please select a show.")).not.toBeInTheDocument();
      unmount();
    }
  });

  it("keeps the one full-page loading circle until the user's predictions load", async () => {
    vi.spyOn(util, "getMyPredictions").mockReturnValue(new Promise(() => {}));
    renderPage();
    // Wait until the shows have loaded and only the predictions are pending.
    await waitFor(() => expect(util.getMyPredictions).toHaveBeenCalled());
    expect(screen.getAllByRole("status", { name: "Loading" })).toHaveLength(1);
    expect(document.querySelector(".page-loading-full")).toBeInTheDocument();
    // No show picker or cards until then, so nothing appears in a second spot.
    expect(screen.queryByText("Show:")).not.toBeInTheDocument();
    // No cards yet: neither the next episode nor the past episodes list.
    expect(screen.queryByText("Episode 2")).not.toBeInTheDocument();
    expect(screen.queryByText("Past episodes")).not.toBeInTheDocument();
    expect(screen.queryByText("No prediction")).not.toBeInTheDocument();
  });

  it("asks for a show when none is selected", async () => {
    renderPage("/predictions");
    expect(await screen.findByText("Please select a show.")).toBeInTheDocument();
  });

  it("lets a user pick and submit for the next episode", async () => {
    const user = userEvent.setup();
    const save = vi.spyOn(util, "savePrediction").mockResolvedValue({ id: "p", episodeId: "e2", contestantIds: ["a"], updatedAt: "x" });
    renderPage();
    expect(await screen.findByText("Episode 2")).toBeInTheDocument();
    await user.click(await screen.findByRole("button", { name: "Alice Smith" }));
    await user.click(screen.getByRole("button", { name: "Submit Prediction" }));
    await waitFor(() => expect(save).toHaveBeenCalledWith("e2", ["a"]));
    // Episode 1 already aired, so it's in the history instead.
    expect(screen.getByText("Episode 1")).toBeInTheDocument();
  });

  it("lists the contestants alphabetically by displayed name", async () => {
    const shows = makeShows();
    shows[0].seasons[0].contestants = [
      { id: "z", name: "zoe Park", seasonId: "se1" },
      { id: "b", name: "Bob Jones", seasonId: "se1" },
      { id: "a", name: "Zed Smith", nickname: "Al", seasonId: "se1" } as any,
    ];
    vi.spyOn(util, "getShows").mockResolvedValue(shows as any);
    renderPage();
    await screen.findByRole("button", { name: "Bob Jones" });
    const names = screen.getAllByRole("button", { pressed: false }).map((b) => b.getAttribute("aria-label"));
    expect(names).toEqual(["Zed Smith", "Bob Jones", "zoe Park"]);
  });

  it("shows a saved prediction as a summary instead of the picker", async () => {
    vi.spyOn(util, "getMyPredictions").mockResolvedValue([{ id: "p", episodeId: "e2", contestantIds: ["b"], updatedAt: "x" }]);
    renderPage();
    expect(await screen.findByText(/You have predicted/)).toHaveTextContent("Bob will go home this episode.");
    expect(screen.getByRole("button", { name: "Update Prediction" })).toBeEnabled();
  });

  it("asks logged-out users to log in", async () => {
    renderPage("/predictions/survivor", { user: { value: null } });
    expect(await screen.findByText("Log in to make predictions.")).toBeInTheDocument();
  });

  it("shows the finale predictor when the next episode is the finale", async () => {
    vi.spyOn(util, "getShows").mockResolvedValue(
      makeShows({}, [{ id: "e9", episodeNumber: 9, seasonId: "se1", airDate: future(), isFinale: true, eliminations: [] }]) as any
    );
    renderPage();
    expect(await screen.findByText(/It's the finale!/)).toBeInTheDocument();
  });

  it("asks a Traitors show's finale for the winning team and saves it", async () => {
    const user = userEvent.setup();
    const shows = makeShows({ format: "TRAITORS" }, [
      { id: "e1", episodeNumber: 1, seasonId: "se1", airDate: past(), eliminations: [] },
      { id: "e9", episodeNumber: 9, seasonId: "se1", airDate: future(), isFinale: true, eliminations: [] },
    ]);
    shows[0].seasons[0].contestants = [
      { id: "a", name: "Alice Smith", seasonId: "se1", team: "FAITHFUL" } as any,
      { id: "b", name: "Bob Jones", seasonId: "se1", team: "TRAITOR" } as any,
    ];
    vi.spyOn(util, "getShows").mockResolvedValue(shows as any);
    const save = vi.spyOn(util, "savePrediction").mockResolvedValue({ id: "p", episodeId: "e9", contestantIds: [], team: "TRAITOR", updatedAt: "x" });
    renderPage();
    expect(await screen.findByText("It's the finale! Will the Faithfuls or the Traitors win?")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Traitors/ }));
    await user.click(screen.getByRole("button", { name: "Submit Prediction" }));
    await waitFor(() => expect(save).toHaveBeenCalledWith("e9", [], "TRAITOR"));
  });

  it("adds a pre-season Traitor picks card above episode 1 on a Traitors show", async () => {
    const user = userEvent.setup();
    const shows = makeShows({ format: "TRAITORS" }, [
      { id: "pre", episodeNumber: 0, seasonId: "se1", isPreSeason: true, eliminationCount: 1, eliminations: [] },
      { id: "e1", episodeNumber: 1, seasonId: "se1", airDate: future(), eliminationCount: 1, eliminations: [] },
    ]);
    (shows[0].seasons[0] as any).startDate = past();
    vi.spyOn(util, "getShows").mockResolvedValue(shows as any);
    const save = vi.spyOn(util, "savePrediction").mockResolvedValue({ id: "p", episodeId: "pre", contestantIds: ["b"], updatedAt: "x" });
    renderPage();
    expect(await screen.findByText("Episode 1: Who will be the Traitors??")).toBeInTheDocument();
    // Episode 1 has no elimination prediction: the Traitor picks are the only
    // prediction until it airs.
    expect(screen.queryByText("Episode 1")).not.toBeInTheDocument();
    expect(screen.getByText(/Episode predictions open once the first episode airs/)).toBeInTheDocument();
    const preCard = screen.getByText("Episode 1: Who will be the Traitors??").closest("section") as HTMLElement;
    expect(within(preCard).getByText("Who's the Traitor? Pick one contestant.")).toBeInTheDocument();
    await user.click(within(preCard).getByRole("button", { name: "Bob Jones" }));
    await user.click(within(preCard).getByRole("button", { name: "Submit Prediction" }));
    await waitFor(() => expect(save).toHaveBeenCalledWith("pre", ["b"]));
  });

  it("has no pre-season card on other shows", async () => {
    const shows = makeShows({}, [
      { id: "pre", episodeNumber: 0, seasonId: "se1", isPreSeason: true, eliminationCount: 1, eliminations: [] },
      { id: "e1", episodeNumber: 1, seasonId: "se1", airDate: future(), eliminationCount: 1, eliminations: [] },
    ]);
    (shows[0].seasons[0] as any).startDate = past();
    vi.spyOn(util, "getShows").mockResolvedValue(shows as any);
    renderPage();
    expect(await screen.findByText("Episode 1")).toBeInTheDocument();
    expect(screen.queryByText("Episode 1: Who will be the Traitors??")).not.toBeInTheDocument();
  });

  it("explains that daily shows aren't supported", async () => {
    vi.spyOn(util, "getShows").mockResolvedValue(makeShows({ rankingMode: "DAILY" }) as any);
    renderPage();
    expect(await screen.findByText("Predictions aren't available for daily shows yet.")).toBeInTheDocument();
  });

  it("says when no next episode is scheduled", async () => {
    vi.spyOn(util, "getShows").mockResolvedValue(
      makeShows({}, [{ id: "e1", episodeNumber: 1, seasonId: "se1", airDate: past(), eliminations: [] }]) as any
    );
    renderPage();
    expect(await screen.findByText(/hasn't been scheduled yet/)).toBeInTheDocument();
  });
});
